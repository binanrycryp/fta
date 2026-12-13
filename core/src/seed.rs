use crate::model::{Account, ApiKey, RequestLog, Settings};
use crate::store::State;
use chrono::{Datelike, Duration, TimeZone, Utc};
use rand::rngs::StdRng;
use rand::{Rng, SeedableRng};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, VecDeque};

pub fn hash_key(key: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(key.as_bytes());
    hex::encode(hasher.finalize())
}

pub const DEMO_KEY: &str = "sk-fb-9f4c2e7a1b8d6350e2a4c6f8091d3b57";
pub const DEMO_KEY_CI: &str = "sk-fb-2b6e8d0f4a1c9357d8e0f2a4c6b8d0e2";

struct SeedAccount {
    label: &'static str,
    email: &'static str,
    plan: &'static str,
    region: &'static str,
    status: &'static str,
    enabled: bool,
    weight: u32,
    latency: u32,
    success: f64,
    daily_limit: u32,
    used: u32,
    rpm: u32,
}

/// Empty, real-data workspace: no fabricated accounts, keys or logs.
pub fn seed_empty() -> State {
    State {
        accounts: Vec::new(),
        keys: Vec::new(),
        logs: VecDeque::new(),
        settings: Settings {
            workspace_name: "FTR Pool".to_string(),
            strategy: "weighted".into(),
            demo_mode: false,
            retries: 2,
            cooldown_seconds: 90,
            health_interval_secs: 120,
            auto_disable_after: 5,
            default_daily_limit: 1200,
            max_logs: 8000,
            updated_at: Utc::now(),
        },
        rr: HashMap::new(),
        seq: 0,
        seeded: true,
    }
}

pub fn seed_state() -> State {
    let now = Utc::now();
    let today = now.format("%Y-%m-%d").to_string();
    let mut rng = StdRng::seed_from_u64(0xF4EE_B0FF);

    let seeds = [
        SeedAccount { label: "Northwind Labs", email: "ops@northwind.dev", plan: "pro", region: "eu-west", status: "healthy", enabled: true, weight: 30, latency: 640, success: 0.994, daily_limit: 1200, used: 812, rpm: 120 },
        SeedAccount { label: "Nova Studio", email: "build@novastudio.io", plan: "pro", region: "us-east", status: "healthy", enabled: true, weight: 25, latency: 520, success: 0.991, daily_limit: 1000, used: 1184, rpm: 120 },
        SeedAccount { label: "Orbit Dev", email: "dev@orbit.tools", plan: "free", region: "us-west", status: "healthy", enabled: true, weight: 18, latency: 880, success: 0.982, daily_limit: 800, used: 604, rpm: 60 },
        SeedAccount { label: "Helix Team", email: "hello@helix.team", plan: "pro", region: "ap-south", status: "healthy", enabled: true, weight: 16, latency: 1140, success: 0.976, daily_limit: 1100, used: 1533, rpm: 90 },
        SeedAccount { label: "Cobalt Ops", email: "infra@cobalt.ops", plan: "free", region: "eu-central", status: "warming", enabled: true, weight: 12, latency: 1320, success: 0.961, daily_limit: 700, used: 147, rpm: 60 },
        SeedAccount { label: "Mesa Works", email: "eng@mesaworks.co", plan: "pro", region: "us-central", status: "healthy", enabled: true, weight: 14, latency: 710, success: 0.987, daily_limit: 1000, used: 966, rpm: 120 },
        SeedAccount { label: "Pixel Forge", email: "pool@pixelforge.app", plan: "free", region: "ap-northeast", status: "healthy", enabled: true, weight: 9, latency: 1580, success: 0.958, daily_limit: 600, used: 512, rpm: 40 },
        SeedAccount { label: "Quartz Labs", email: "ai@quartz.run", plan: "free", region: "eu-north", status: "rate_limited", enabled: true, weight: 3, latency: 1890, success: 0.912, daily_limit: 500, used: 240, rpm: 30 },
        SeedAccount { label: "Ion Collective", email: "lab@ion.dev", plan: "free", region: "us-east", status: "expired", enabled: false, weight: 0, latency: 2200, success: 0.71, daily_limit: 400, used: 0, rpm: 30 },
    ];

    let mut accounts: Vec<Account> = seeds
        .iter()
        .enumerate()
        .map(|(i, s)| {
            let token = format!("fbs_sess_{:x}{:x}", rng.gen::<u64>(), rng.gen::<u64>());
            Account {
                id: format!("acc_{:02}", i + 1),
                label: s.label.to_string(),
                email: s.email.to_string(),
                plan: s.plan.to_string(),
                region: s.region.to_string(),
                status: s.status.to_string(),
                enabled: s.enabled,
                priority: if s.plan == "pro" { 1 } else { 2 },
                weight: s.weight,
                token_hint: format!("...{}", &token[token.len() - 4..]),
                session_token: token,
                base_url: None,
                provider_models: Vec::new(),
                daily_limit: s.daily_limit,
                used_today: s.used,
                quota_day: today.clone(),
                rpm_limit: s.rpm,
                latency_ms: s.latency,
                success_rate: s.success,
                requests_total: (s.used as u64) * 6 + 420,
                errors_total: ((s.used as f64) * 0.09) as u64 + 11,
                last_used_at: Some(now - Duration::minutes(rng.gen_range(1..50))),
                last_error: if s.status == "rate_limited" {
                    Some("429 upstream quota: retry after cooldown".into())
                } else if s.status == "expired" {
                    Some("401 session expired: re-auth required".into())
                } else {
                    None
                },
                cooldown_until: if s.status == "rate_limited" {
                    Some(now + Duration::minutes(11))
                } else {
                    None
                },
                created_at: now - Duration::days(rng.gen_range(18..90)),
                source: "manual".into(),
            }
        })
        .collect();
    accounts[4].last_used_at = Some(now - Duration::seconds(40));

    let keys = vec![
        ApiKey {
            id: "key_primary".into(),
            name: "Production CLI".into(),
            prefix: DEMO_KEY[..16].to_string(),
            hash: hash_key(DEMO_KEY),
            created_at: now - Duration::days(42),
            last_used_at: Some(now - Duration::minutes(2)),
            revoked: false,
            requests: 18_402,
            limit_per_min: 240,
            models: vec!["*".into()],
        },
        ApiKey {
            id: "key_ci".into(),
            name: "CI / nightly".into(),
            prefix: DEMO_KEY_CI[..16].to_string(),
            hash: hash_key(DEMO_KEY_CI),
            created_at: now - Duration::days(11),
            last_used_at: Some(now - Duration::hours(3)),
            revoked: false,
            requests: 2_918,
            limit_per_min: 60,
            models: vec!["solar-mini-4.5".into(), "nemotron-3-nano".into()],
        },
    ];

    let model_weights: Vec<(&str, f64)> = vec![
        ("deepseek-v4.1-flash", 0.38),
        ("solar-pro-4", 0.17),
        ("qwen3-coder-480b", 0.12),
        ("llama-4.1-70b", 0.10),
        ("glm-4.6", 0.08),
        ("kimi-k2", 0.06),
        ("solar-mini-4.5", 0.06),
        ("nemotron-3-nano", 0.03),
    ];

    let mut logs: Vec<RequestLog> = Vec::new();
    let clients = ["freebuff-cli/2.4.1", "cursor/0.48.2", "sdk-python/1.2.0", "web-playground"];
    let mut log_seq: u64 = 0;

    // 30 days of traffic, hourly buckets. Recent days are heavier.
    for day in (0..30).rev() {
        for hour in 0..24 {
            let recency = if day <= 2 { 1.0 } else if day <= 6 { 0.82 } else { 0.6 };
            let daytime = if (8..=19).contains(&hour) {
                1.0
            } else if (6..8).contains(&hour) || (20..23).contains(&hour) {
                0.55
            } else {
                0.22
            };
            let base = (13.0f64 * recency * daytime).round() as u32;
            let count = base + rng.gen_range(0..=(base / 2 + 1));
            for _ in 0..count {
                log_seq += 1;
                let minute = rng.gen_range(0..60);
                let second = rng.gen_range(0..60);
                let ts = Utc
                    .with_ymd_and_hms(
                        now.year(),
                        now.month(),
                        now.day(),
                        0,
                        0,
                        0,
                    )
                    .single()
                    .unwrap_or(now)
                    - Duration::days(day as i64)
                    + Duration::hours(hour as i64)
                    + Duration::minutes(minute as i64)
                    + Duration::seconds(second as i64);
                if ts > now {
                    continue;
                }

                let roll: f64 = rng.gen();
                let mut acc = 0.0;
                let mut model = "deepseek-v4.1-flash";
                for (m, w) in &model_weights {
                    acc += *w;
                    if roll <= acc {
                        model = m;
                        break;
                    }
                }

                let account_idx = pick_weighted(&accounts, &mut rng);
                let account = &accounts[account_idx];
                let key_roll: f64 = rng.gen();
                let (key_id, key_name) = if key_roll < 0.62 {
                    (Some("key_primary".to_string()), Some("Production CLI".to_string()))
                } else if key_roll < 0.87 {
                    (Some("key_ci".to_string()), Some("CI / nightly".to_string()))
                } else {
                    (None, None)
                };
                let endpoint = if key_id.is_none() {
                    "/v1/chat/completions".to_string()
                } else if rng.gen::<f64>() < 0.07 {
                    "/v1/models".to_string()
                } else {
                    "/v1/chat/completions".to_string()
                };

                let failure_roll: f64 = rng.gen();
                let (status, ok, error) = if account.status == "rate_limited" {
                    (429, false, Some("upstream account cooling down".to_string()))
                } else if account.status == "expired" {
                    (401, false, Some("session expired".to_string()))
                } else if failure_roll > 0.988 {
                    if failure_roll > 0.997 {
                        (502, false, Some("upstream connection reset".to_string()))
                    } else {
                        (429, false, Some("upstream rate limit".to_string()))
                    }
                } else {
                    (200, true, None)
                };

                let speed_factor = match model {
                    "kimi-k2" => 1.9,
                    "qwen3-coder-480b" => 1.35,
                    "deepseek-v4.1-flash" => 0.85,
                    "solar-mini-4.5" | "nemotron-3-nano" => 0.5,
                    _ => 1.0,
                };
                let latency = ((account.latency_ms as f64) * speed_factor
                    + rng.gen_range(0.0..420.0)) as u32;
                let prompt_tokens = if endpoint == "/v1/models" {
                    0
                } else {
                    rng.gen_range(120..1400)
                };
                let completion_tokens = if endpoint == "/v1/models" || !ok {
                    0
                } else {
                    rng.gen_range(80..1200)
                };

                logs.push(RequestLog {
                    id: format!("req_{:06}", log_seq),
                    ts,
                    account_id: account.id.clone(),
                    account_label: account.label.clone(),
                    model: if endpoint == "/v1/models" { "catalog".to_string() } else { model.to_string() },
                    endpoint,
                    status,
                    ok,
                    latency_ms: if ok { latency } else { latency + 180 },
                    prompt_tokens,
                    completion_tokens,
                    key_id,
                    key_name,
                    client: clients[rng.gen_range(0..clients.len())].to_string(),
                    error,
                });
            }
        }
    }

    // Align the live quota counters with the generated last-24h traffic.
    let day_cutoff = now - Duration::hours(24);
    let mut recent: HashMap<String, u32> = HashMap::new();
    for l in &logs {
        if l.ts >= day_cutoff {
            *recent.entry(l.account_id.clone()).or_insert(0) += 1;
        }
    }
    for a in &mut accounts {
        let hits = recent.get(&a.id).copied().unwrap_or(0);
        a.used_today = (hits * 2 + rng.gen_range(0..30)).min(a.daily_limit.saturating_sub(5));
    }

    logs.sort_by(|a, b| a.ts.cmp(&b.ts));
    let mut log_deque: VecDeque<RequestLog> = logs.into();
    while log_deque.len() > 8000 {
        log_deque.pop_front();
    }

    State {
        accounts,
        keys,
        logs: log_deque,
        settings: Settings {
            workspace_name: "FTR Pool".to_string(),
            strategy: "weighted".into(),
            demo_mode: true,
            retries: 2,
            cooldown_seconds: 90,
            health_interval_secs: 120,
            auto_disable_after: 5,
            default_daily_limit: 1200,
            max_logs: 8000,
            updated_at: now,
        },
        rr: HashMap::new(),
        seq: 0,
        seeded: true,
    }
}

fn pick_weighted(accounts: &[Account], rng: &mut StdRng) -> usize {
    let total: u32 = accounts
        .iter()
        .filter(|a| a.enabled && a.status != "expired")
        .map(|a| a.weight.max(1))
        .sum();
    if total == 0 {
        return 0;
    }
    let mut point = rng.gen_range(0..total);
    for (i, a) in accounts.iter().enumerate() {
        if !a.enabled || a.status == "expired" {
            continue;
        }
        let w = a.weight.max(1);
        if point < w {
            return i;
        }
        point -= w;
    }
    0
}

