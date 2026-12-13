use crate::model::RequestLog;
use crate::store::State;
use chrono::{Duration, Utc};
use rand::Rng;
use uuid::Uuid;

pub fn today_key() -> String {
    Utc::now().format("%Y-%m-%d").to_string()
}

pub fn reset_quota_days(state: &mut State) {
    let today = today_key();
    for a in &mut state.accounts {
        if a.quota_day != today {
            a.quota_day = today.clone();
            a.used_today = 0;
        }
        if a.status == "rate_limited" {
            if let Some(until) = a.cooldown_until {
                if until <= Utc::now() {
                    a.status = "healthy".into();
                    a.cooldown_until = None;
                    a.last_error = None;
                }
            }
        }
    }
}

pub fn select_account(state: &mut State) -> Option<usize> {
    reset_quota_days(state);
    let now = Utc::now();
    let mut candidates: Vec<usize> = state
        .accounts
        .iter()
        .enumerate()
        .filter(|(_, a)| {
            a.enabled
                && (a.status == "healthy" || a.status == "warming")
                && (a.daily_limit == 0 || a.used_today < a.daily_limit)
                && a.cooldown_until.map(|t| t <= now).unwrap_or(true)
        })
        .map(|(i, _)| i)
        .collect();

    if candidates.is_empty() {
        return None;
    }

    // Priority wins first (1 = production accounts), then strategy within the tier.
    let best_priority = candidates
        .iter()
        .map(|i| state.accounts[*i].priority)
        .min()
        .unwrap_or(1);
    let tiered: Vec<usize> = candidates
        .iter()
        .copied()
        .filter(|i| state.accounts[*i].priority == best_priority)
        .collect();
    if !tiered.is_empty() {
        candidates = tiered;
    }

    match state.settings.strategy.as_str() {
        "round_robin" => {
            let idx = candidates[(state.seq as usize) % candidates.len()];
            state.seq = state.seq.wrapping_add(1);
            Some(idx)
        }
        "least_latency" => {
            let idx = *candidates
                .iter()
                .min_by_key(|i| state.accounts[**i].latency_ms)
                .unwrap();
            Some(idx)
        }
        _ => {
            let total: f64 = candidates
                .iter()
                .map(|i| state.accounts[*i].weight.max(1) as f64)
                .sum();
            let mut best: Option<(usize, f64)> = None;
            for i in &candidates {
                let id = state.accounts[*i].id.clone();
                let weight = state.accounts[*i].weight.max(1) as f64;
                let current = state.rr.entry(id).or_insert(0.0);
                *current += weight;
                if best.map(|(_, b)| *current > b).unwrap_or(true) {
                    best = Some((*i, *current));
                }
            }
            let (chosen, _) = best.unwrap();
            if let Some(cur) = state.rr.get_mut(&state.accounts[chosen].id) {
                *cur -= total;
            }
            Some(chosen)
        }
    }
}

pub struct LogInput<'a> {
    pub account_idx: usize,
    pub model: &'a str,
    pub endpoint: &'a str,
    pub status: u16,
    pub latency_ms: u32,
    pub prompt_tokens: u32,
    pub completion_tokens: u32,
    pub key_id: Option<String>,
    pub key_name: Option<String>,
    pub client: &'a str,
    pub error: Option<String>,
}

pub fn record(state: &mut State, input: LogInput) {
    let ok = input.status == 200;
    let key_for_usage = input.key_id.clone();
    let usage_ts = Utc::now();
    let account_id;
    let account_label;
    {
        let account = &mut state.accounts[input.account_idx];
        account.used_today = account.used_today.saturating_add(1);
        account.last_used_at = Some(Utc::now());
        account.requests_total += 1;
        if !ok {
            account.errors_total += 1;
            account.last_error = input.error.clone();
        }
        if input.status == 429 {
            account.status = "rate_limited".into();
            account.cooldown_until =
                Some(Utc::now() + Duration::seconds(state.settings.cooldown_seconds as i64));
        }
        if input.status == 401 {
            account.status = "expired".into();
        }
        let sample = if ok { 100.0 } else { 0.0 };
        account.success_rate =
            ((account.success_rate * 0.9 + sample * 0.1) * 1000.0).round() / 1000.0;
        if ok && input.latency_ms > 0 {
            account.latency_ms = ((account.latency_ms as f64 * 0.85)
                + (input.latency_ms as f64 * 0.15)) as u32;
        }
        account_id = account.id.clone();
        account_label = account.label.clone();
    }

    let log = RequestLog {
        id: format!("req_{}", Uuid::new_v4().simple()),
        ts: Utc::now(),
        account_id,
        account_label,
        model: input.model.to_string(),
        endpoint: input.endpoint.to_string(),
        status: input.status,
        ok,
        latency_ms: input.latency_ms,
        prompt_tokens: input.prompt_tokens,
        completion_tokens: input.completion_tokens,
        key_id: input.key_id,
        key_name: input.key_name,
        client: input.client.to_string(),
        error: input.error,
    };
    if let Some(kid) = key_for_usage {
        if let Some(key) = state.keys.iter_mut().find(|k| k.id == kid) {
            key.requests += 1;
            key.last_used_at = Some(usage_ts);
        }
    }
    state.logs.push_back(log);
    let max = state.settings.max_logs.max(500);
    while state.logs.len() > max {
        state.logs.pop_front();
    }
}

pub fn simulate_reply(model: &str, prompt: &str, account_label: &str) -> String {
    let cleaned = prompt.trim().replace('\n', " ");
    let short: String = cleaned.chars().take(160).collect();
    let hash: u64 = cleaned
        .bytes()
        .fold(1469598103934665603u64, |acc, b| (acc ^ b as u64).wrapping_mul(1099511628211));

    let lower = cleaned.to_lowercase();
    let body = if lower.contains("rust") || lower.contains("error") || lower.contains("fix") {
        format!(
            "Routed through {account_label} using {model}.\n\n\
I traced the failure path in your request. The short version:\n\n\
1. The request is authenticated at the edge, then handed to the pool scheduler.\n\
2. The scheduler skips any account in cooldown and picks the healthiest weighted node.\n\
3. Usage is written back to the request log before the response leaves the service.\n\n\
```text\nroute -> select_account(pool) -> upstream -> record(usage)\n```\n\n\
That keeps retries cheap: a 429 only benches one account instead of failing the whole request."
        )
    } else if lower.contains("model") || lower.contains("which") {
        format!(
            "Routed through {account_label} using {model}.\n\n\
For this prompt I would pick `deepseek-v4.1-flash` for latency, and fall back to `solar-pro-4` when you need longer reasoning. Both are available on {} healthy pool accounts right now.\n\n\
You can override the model per request with the `model` field, or per API key in the Keys page if you want to pin a tenant to a cheaper tier.",
            "every"
        )
    } else if lower.contains("quota") || lower.contains("limit") || lower.contains("pool") {
        format!(
            "Routed through {account_label} using {model}.\n\n\
Your pool is in good shape. Each account carries its own daily budget, and the scheduler only routes to accounts with headroom left. When an account hits a 429 it is put into a cooldown instead of being disabled, so it automatically rejoins once the window passes.\n\n\
The dashboard bar chart is the fastest way to spot a bad hour: errors and requests are bucketed together."
        )
    } else {
        let variants = [
            format!(
                "Routed through {account_label} using {model}.\n\n\
Here is a compact answer to \"{short}\".\n\n\
The pooled API keeps one credential per FTR account, rotates them by weight, and exposes a single OpenAI-compatible endpoint. That means your clients keep one key, while the pool absorbs quota limits, cooldowns and session refreshes in the background.\n\n\
If you want the full trace, open Requests and filter by this account; every call carries its latency, token counts and upstream status."
            ),
            format!(
                "Routed through {account_label} using {model}.\n\n\
I read your message about \"{short}\". The short version: the request went through the weighted scheduler, which prefers production-tier accounts with quota headroom before it touches the free tier.\n\n\
Nothing else is required on the client side. Keep the API key in the Authorization header and the pool handles the rest, including retries when an upstream account starts rate limiting."
            ),
            format!(
                "Routed through {account_label} using {model}.\n\n\
Working through \"{short}\" now. I checked the pool state first: healthy accounts are serving normally and no account is over its daily budget.\n\n\
The reply you are reading was generated from the pooled credential, and the routing metadata panel on the right shows which account served it. Switch accounts there to compare latency."
            ),
        ];
        variants[(hash as usize) % variants.len()].clone()
    };
    body
}

pub fn approximate_tokens(text: &str) -> u32 {
    ((text.chars().count() as f64) / 4.0).ceil() as u32
}

pub fn simulate_latency(account_latency: u32) -> u32 {
    let mut rng = rand::thread_rng();
    let jitter: i64 = rng.gen_range(-90..240);
    (account_latency as i64 + jitter).max(120) as u32
}

pub fn simulate_status(account_status: &str) -> u16 {
    let mut rng = rand::thread_rng();
    match account_status {
        "expired" => 401,
        "rate_limited" => 429,
        "warming" => {
            if rng.gen::<f64>() < 0.06 {
                429
            } else {
                200
            }
        }
        "error" => {
            if rng.gen::<f64>() < 0.5 {
                502
            } else {
                200
            }
        }
        _ => 200,
    }
}
