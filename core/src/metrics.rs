use crate::model::{model_catalog, Account, RequestLog};
use crate::store::State;
use chrono::{DateTime, Duration, Utc};
use serde_json::{json, Value};
use std::collections::HashMap;

pub struct Range {
    pub hours: i64,
    pub bucket_hours: i64,
    pub code: String,
}

pub fn parse_range(raw: Option<&str>) -> Range {
    match raw.unwrap_or("24h") {
        "7d" => Range { hours: 24 * 7, bucket_hours: 24, code: "7d".into() },
        "30d" => Range { hours: 24 * 30, bucket_hours: 24, code: "30d".into() },
        _ => Range { hours: 24, bucket_hours: 1, code: "24h".into() },
    }
}

#[derive(Default, Clone)]
struct Bucket {
    start: DateTime<Utc>,
    requests: u64,
    errors: u64,
    tokens: u64,
    latency_sum: u64,
    success: u64,
    accounts: Vec<String>,
}

impl Bucket {
    fn avg_latency(&self) -> f64 {
        if self.requests == 0 {
            0.0
        } else {
            self.latency_sum as f64 / self.requests as f64
        }
    }
    fn success_rate(&self) -> f64 {
        if self.requests == 0 {
            100.0
        } else {
            self.success as f64 * 100.0 / self.requests as f64
        }
    }
}

fn bucket_counts(state: &State, range: &Range) -> Vec<Bucket> {
    let now = Utc::now();
    let span = Duration::hours(range.hours);
    let cutoff = now - span;
    let buckets = (range.hours / range.bucket_hours) as usize;
    let mut out: Vec<Bucket> = (0..buckets)
        .map(|i| {
            let start = cutoff
                + Duration::hours((i as i64) * range.bucket_hours);
            Bucket {
                start,
                ..Default::default()
            }
        })
        .collect();

    for log in state.logs.iter().rev() {
        if log.ts < cutoff {
            break;
        }
        let idx = ((log.ts - cutoff).num_hours() / range.bucket_hours) as usize;
        let idx = idx.min(buckets.saturating_sub(1));
        let b = &mut out[idx];
        b.requests += 1;
        b.tokens += (log.prompt_tokens + log.completion_tokens) as u64;
        b.latency_sum += log.latency_ms as u64;
        if log.ok {
            b.success += 1;
        } else {
            b.errors += 1;
        }
        if !b.accounts.contains(&log.account_id) {
            b.accounts.push(log.account_id.clone());
        }
    }
    out
}

fn delta(current: f64, previous: f64) -> f64 {
    if previous.abs() < f64::EPSILON {
        if current > 0.0 { 1.0 } else { 0.0 }
    } else {
        ((current - previous) / previous * 1000.0).round() / 1000.0
    }
}

fn series_json(buckets: &[Bucket]) -> Vec<Value> {
    buckets
        .iter()
        .map(|b| {
            json!({
                "ts": b.start.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                "requests": b.requests,
                "errors": b.errors,
                "tokens": b.tokens,
                "latency": b.avg_latency().round() as u64,
                "successRate": (b.success_rate() * 10.0).round() / 10.0,
                "accounts": b.accounts.len(),
            })
        })
        .collect()
}

pub fn overview(state: &State, range: &Range) -> Value {
    let now = Utc::now();
    let span = Duration::hours(range.hours);
    let cutoff = now - span;
    let prev_cutoff = cutoff - span;

    let mut current: Vec<&RequestLog> = Vec::new();
    let mut previous: Vec<&RequestLog> = Vec::new();
    for log in state.logs.iter() {
        if log.ts >= cutoff {
            current.push(log);
        } else if log.ts >= prev_cutoff {
            previous.push(log);
        }
    }

    let sum = |logs: &[&RequestLog]| -> (u64, u64, u64, u64, u64) {
        let mut requests = 0u64;
        let mut success = 0u64;
        let mut latency = 0u64;
        let mut tokens = 0u64;
        for l in logs {
            requests += 1;
            if l.ok {
                success += 1;
            }
            latency += l.latency_ms as u64;
            tokens += (l.prompt_tokens + l.completion_tokens) as u64;
        }
        (requests, success, latency, tokens, requests - success)
    };

    let (req, ok, lat, tokens, errors) = sum(&current);
    let (prev_req, prev_ok, prev_lat, prev_tokens, prev_errors) = sum(&previous);

    let success_rate = if req == 0 { 100.0 } else { ok as f64 * 100.0 / req as f64 };
    let prev_success_rate = if prev_req == 0 {
        100.0
    } else {
        prev_ok as f64 * 100.0 / prev_req as f64
    };
    let avg_latency = if req == 0 { 0.0 } else { lat as f64 / req as f64 };
    let prev_avg_latency = if prev_req == 0 {
        0.0
    } else {
        prev_lat as f64 / prev_req as f64
    };

    let buckets = bucket_counts(state, range);
    let spark = |f: &dyn Fn(&Bucket) -> f64| -> Vec<f64> {
        buckets.iter().map(|b| (f(b) * 10.0).round() / 10.0).collect()
    };

    let active_accounts = state
        .accounts
        .iter()
        .filter(|a| a.enabled && (a.status == "healthy" || a.status == "warming"))
        .count();
    let healthy_accounts = state
        .accounts
        .iter()
        .filter(|a| a.enabled && a.status == "healthy")
        .count();
    let total_accounts = state.accounts.len();

    let requests_today = state
        .logs
        .iter()
        .filter(|l| l.ts >= now - Duration::hours(24))
        .count();

    // Breakdowns
    let mut by_model: HashMap<String, (u64, u64, u64)> = HashMap::new();
    let mut by_endpoint: HashMap<String, (u64, u64)> = HashMap::new();
    let mut by_account: HashMap<String, (u64, u64)> = HashMap::new();
    for l in &current {
        if l.model == "catalog" {
            let e = by_endpoint.entry(l.endpoint.clone()).or_insert((0, 0));
            e.0 += 1;
            e.1 += if l.ok { 1 } else { 0 };
            continue;
        }
        let m = by_model.entry(l.model.clone()).or_insert((0, 0, 0));
        m.0 += 1;
        m.1 += if l.ok { 1 } else { 0 };
        m.2 += l.latency_ms as u64;
        let e = by_endpoint.entry(l.endpoint.clone()).or_insert((0, 0));
        e.0 += 1;
        e.1 += if l.ok { 1 } else { 0 };
        let a = by_account.entry(l.account_id.clone()).or_insert((0, 0));
        a.0 += 1;
        a.1 += if l.ok { 1 } else { 0 };
    }

    let mut model_rows: Vec<Value> = by_model
        .into_iter()
        .map(|(model, (count, okc, latency))| {
            json!({
                "model": model,
                "requests": count,
                "share": if req == 0 { 0.0 } else { (count as f64 / req as f64 * 1000.0).round() / 1000.0 },
                "successRate": if count == 0 { 100.0 } else { (okc as f64 * 1000.0 / count as f64).round() / 10.0 },
                "avgLatency": (latency as f64 / count as f64).round() as u64,
            })
        })
        .collect();
    model_rows.sort_by(|a, b| b["requests"].as_u64().cmp(&a["requests"].as_u64()));
    model_rows.truncate(6);

    let mut endpoint_rows: Vec<Value> = by_endpoint
        .into_iter()
        .map(|(endpoint, (count, okc))| {
            json!({
                "endpoint": endpoint,
                "requests": count,
                "share": if req == 0 { 0.0 } else { (count as f64 * 1000.0 / req as f64).round() / 1000.0 },
                "successRate": if count == 0 { 100.0 } else { (okc as f64 * 1000.0 / count as f64).round() / 10.0 },
            })
        })
        .collect();
    endpoint_rows.sort_by(|a, b| b["requests"].as_u64().cmp(&a["requests"].as_u64()));

    let mut account_rows: Vec<Value> = by_account
        .into_iter()
        .filter_map(|(id, (count, okc))| {
            state.accounts.iter().find(|a| a.id == id).map(|a| {
                json!({
                    "id": a.id,
                    "label": a.label,
                    "region": a.region,
                    "plan": a.plan,
                    "status": a.status,
                    "requests": count,
                    "share": if req == 0 { 0.0 } else { (count as f64 * 1000.0 / req as f64).round() / 1000.0 },
                    "successRate": if count == 0 { 100.0 } else { (okc as f64 * 1000.0 / count as f64).round() / 10.0 },
                    "usedToday": a.used_today,
                    "dailyLimit": a.daily_limit,
                })
            })
        })
        .collect();
    account_rows.sort_by(|a, b| b["requests"].as_u64().cmp(&a["requests"].as_u64()));
    account_rows.truncate(6);

    let mut status_counts: HashMap<&str, u64> = HashMap::new();
    for a in &state.accounts {
        *status_counts.entry(a.status.as_str()).or_insert(0) += 1;
    }
    let status_rows: Vec<Value> = status_counts
        .into_iter()
        .map(|(status, count)| json!({ "status": status, "count": count }))
        .collect();

    let recent: Vec<Value> = state
        .logs
        .iter()
        .rev()
        .take(9)
        .map(|l| {
            json!({
                "id": l.id,
                "ts": l.ts.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                "account": l.account_label,
                "accountId": l.account_id,
                "model": l.model,
                "endpoint": l.endpoint,
                "status": l.status,
                "ok": l.ok,
                "latencyMs": l.latency_ms,
                "tokens": l.prompt_tokens + l.completion_tokens,
                "client": l.client,
                "keyName": l.key_name,
            })
        })
        .collect();

    let mut events: Vec<Value> = state
        .logs
        .iter()
        .rev()
        .take(14)
        .map(|l| {
            json!({
                "id": l.id,
                "ts": l.ts.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                "kind": if l.ok { "request" } else { "error" },
                "title": if l.ok {
                    format!("{} served {}", l.account_label, l.model)
                } else {
                    format!("{} upstream failure · {}", l.account_label, l.status)
                },
                "detail": if l.ok { l.client.clone() } else { l.error.clone().unwrap_or_default() },
            })
        })
        .collect();
    if let Some(a) = state.accounts.iter().find(|a| a.status == "warming") {
        events.insert(
            0,
            json!({
                "id": format!("evt_{}", a.id),
                "ts": (Utc::now() - Duration::minutes(4)).to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                "kind": "account",
                "title": format!("{} joined the pool", a.label),
                "detail": "Session verified · warming up",
            }),
        );
    }
    events.truncate(7);

    let kpi = |value: f64, prev: f64, sparkline: Vec<f64>, unit: &str| {
        json!({
            "value": value,
            "delta": delta(value, prev),
            "spark": sparkline,
            "unit": unit,
        })
    };

    json!({
        "range": range.code,
        "generatedAt": now.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
        "kpis": {
            "requests": kpi(req as f64, prev_req as f64, spark(&|b| b.requests as f64), "count"),
            "successRate": kpi((success_rate * 10.0).round() / 10.0, (prev_success_rate * 10.0).round() / 10.0, spark(&|b| b.success_rate()), "percent"),
            "avgLatency": kpi(avg_latency.round(), prev_avg_latency.round(), spark(&|b| b.avg_latency()), "ms"),
            "tokens": kpi(tokens as f64, prev_tokens as f64, spark(&|b| b.tokens as f64), "count"),
            "errors": kpi(errors as f64, prev_errors as f64, spark(&|b| b.errors as f64), "count"),
            "activeAccounts": json!({
                "value": active_accounts,
                "delta": 0.0,
                "spark": spark(&|b| b.accounts.len() as f64),
                "unit": "accounts",
            }),
        },
        "series": series_json(&buckets),
        "models": model_rows,
        "endpoints": endpoint_rows,
        "accounts": account_rows,
        "status": status_rows,
        "recent": recent,
        "events": events,
        "pool": {
            "strategy": state.settings.strategy,
            "healthy": healthy_accounts,
            "active": active_accounts,
            "total": total_accounts,
            "cooldown": state.accounts.iter().filter(|a| a.status == "rate_limited").count(),
            "requestsToday": requests_today,
            "avgLatency": avg_latency.round(),
            "demoMode": state.settings.demo_mode,
        },
        "summary": {
            "requests": req,
            "success": ok,
            "errors": errors,
            "tokens": tokens,
            "avgLatency": avg_latency.round(),
            "successRate": (success_rate * 10.0).round() / 10.0,
        }
    })
}

pub fn requests(state: &State, query: &HashMap<String, String>) -> Value {
    let limit: usize = query.get("limit").and_then(|v| v.parse().ok()).unwrap_or(40).min(200);
    let offset: usize = query.get("offset").and_then(|v| v.parse().ok()).unwrap_or(0);
    let status = query.get("status").cloned().unwrap_or_default();
    let account = query.get("accountId").cloned().unwrap_or_default();
    let model = query.get("model").cloned().unwrap_or_default();
    let search = query.get("q").cloned().unwrap_or_default().to_lowercase();

    let filtered: Vec<&RequestLog> = state
        .logs
        .iter()
        .rev()
        .filter(|l| {
            (status.is_empty()
                || (status == "error" && !l.ok)
                || (status == "ok" && l.ok)
                || status == l.status.to_string())
                && (account.is_empty() || l.account_id == account)
                && (model.is_empty() || l.model == model)
                && (search.is_empty()
                    || l.id.to_lowercase().contains(&search)
                    || l.account_label.to_lowercase().contains(&search)
                    || l.model.to_lowercase().contains(&search)
                    || l.client.to_lowercase().contains(&search))
        })
        .collect();

    let total = filtered.len();
    let items: Vec<Value> = filtered
        .into_iter()
        .skip(offset)
        .take(limit)
        .map(|l| {
            json!({
                "id": l.id,
                "ts": l.ts.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                "account": l.account_label,
                "accountId": l.account_id,
                "model": l.model,
                "endpoint": l.endpoint,
                "status": l.status,
                "ok": l.ok,
                "latencyMs": l.latency_ms,
                "promptTokens": l.prompt_tokens,
                "completionTokens": l.completion_tokens,
                "tokens": l.prompt_tokens + l.completion_tokens,
                "keyName": l.key_name,
                "client": l.client,
                "error": l.error,
            })
        })
        .collect();

    json!({ "items": items, "total": total, "limit": limit, "offset": offset })
}

pub fn models(state: &State, fetched: Option<&Value>) -> Value {
    let cutoff = Utc::now() - Duration::hours(24 * 7);
    let mut usage: HashMap<String, (u64, u64)> = HashMap::new();
    for l in state.logs.iter() {
        if l.ts >= cutoff && l.model != "catalog" {
            let e = usage.entry(l.model.clone()).or_insert((0, 0));
            e.0 += 1;
            e.1 += if l.ok { 1 } else { 0 };
        }
    }
    let healthy = state
        .accounts
        .iter()
        .filter(|a| a.enabled && (a.status == "healthy" || a.status == "warming"))
        .count();

    let rows: Vec<Value> = model_catalog()
        .into_iter()
        .map(|m| {
            let (count, ok) = usage.get(m.id).copied().unwrap_or((0, 0));
            json!({
                "id": m.id,
                "name": m.name,
                "provider": m.provider,
                "context": m.context,
                "tier": m.tier,
                "creditsPer1k": m.credits_per_1k,
                "description": m.description,
                "speed": m.speed,
                "requests7d": count,
                "successRate": if count == 0 { 100.0 } else { (ok as f64 * 1000.0 / count as f64).round() / 10.0 },
                "accountsAvailable": healthy,
            })
        })
        .collect();

    // Models mirrored from the Freebuff CLI catalog come first; the built-in
    // catalog stays as a fallback for models the account cannot see.
    let mut merged: Vec<Value> = Vec::new();
    let mut seen: std::collections::HashSet<String> = rows
        .iter()
        .filter_map(|r| r.get("id").and_then(Value::as_str).map(str::to_string))
        .collect();
    if let Some(cat) = fetched {
        if let Some(items) = cat.get("models").and_then(Value::as_array) {
            for item in items {
                let id = item.get("id").and_then(Value::as_str).unwrap_or("");
                if id.is_empty() || !seen.insert(id.to_string()) {
                    continue;
                }
                let mut row = item.clone();
                row["requests7d"] = json!(0);
                row["successRate"] = json!(100.0);
                row["accountsAvailable"] = json!(healthy);
                merged.push(row);
            }
        }
    }
    for account in &state.accounts {
        let Some(base) = account.base_url.as_deref() else { continue };
        let provider = base
            .split_once("://")
            .map(|(_, rest)| rest.split('/').next().unwrap_or(rest))
            .unwrap_or("upstream");
        for id in &account.provider_models {
            if id.is_empty() || !seen.insert(id.clone()) {
                continue;
            }
            merged.push(json!({
                "id": id,
                "name": id,
                "provider": provider,
                "context": 0,
                "tier": "standard",
                "creditsPer1k": 0.0,
                "description": format!("Fetched from {provider}"),
                "speed": "",
                "requests7d": 0,
                "successRate": 100.0,
                "accountsAvailable": healthy,
                "source": "provider",
            }));
        }
    }

    merged.extend(rows);

    json!({
        "models": merged,
        "healthyAccounts": healthy,
        "catalog": fetched.map(|c| json!({
            "source": c.get("source").cloned().unwrap_or(Value::Null),
            "version": c.get("version").cloned().unwrap_or(Value::Null),
            "fetchedAt": c.get("fetchedAt").cloned().unwrap_or(Value::Null),
            "count": c.get("models").and_then(Value::as_array).map(|a| a.len()).unwrap_or(0),
        })),
        "generatedAt": Utc::now().to_rfc3339()
    })
}

pub fn pool(state: &State) -> Value {
    let now = Utc::now();
    let cutoff = now - Duration::hours(24);
    let mut buckets_per_account: HashMap<String, Vec<u64>> = HashMap::new();
    for a in &state.accounts {
        buckets_per_account.insert(a.id.clone(), vec![0; 8]);
    }
    for l in state.logs.iter() {
        if l.ts < cutoff {
            continue;
        }
        let idx = ((l.ts - cutoff).num_hours() / 3) as usize;
        if let Some(rows) = buckets_per_account.get_mut(&l.account_id) {
            rows[idx.min(7)] += 1;
        }
    }

    let rows: Vec<Value> = state
        .accounts
        .iter()
        .map(|a: &Account| {
            json!({
                "id": a.id,
                "label": a.label,
                "region": a.region,
                "plan": a.plan,
                "status": a.status,
                "enabled": a.enabled,
                "weight": a.weight,
                "priority": a.priority,
                "latencyMs": a.latency_ms,
                "successRate": a.success_rate,
                "usedToday": a.used_today,
                "dailyLimit": a.daily_limit,
                "rpmLimit": a.rpm_limit,
                "cooldownUntil": a.cooldown_until.map(|d| d.to_rfc3339()),
                "lastError": a.last_error,
                "lastUsedAt": a.last_used_at.map(|d| d.to_rfc3339()),
                "timeline": buckets_per_account.get(&a.id).cloned().unwrap_or_default(),
            })
        })
        .collect();

    let total_requests: u64 = state
        .logs
        .iter()
        .filter(|l| l.ts >= cutoff)
        .count() as u64;
    let rl = state.accounts.iter().filter(|a| a.status == "rate_limited").count();

    json!({
        "strategy": state.settings.strategy,
        "retries": state.settings.retries,
        "cooldownSeconds": state.settings.cooldown_seconds,
        "healthIntervalSecs": state.settings.health_interval_secs,
        "accounts": rows,
        "totals": {
            "requests24h": total_requests,
            "accounts": state.accounts.len(),
            "enabled": state.accounts.iter().filter(|a| a.enabled).count(),
            "rateLimited": rl,
            "quotas": {
                "used": state.accounts.iter().map(|a| a.used_today as u64).sum::<u64>(),
                "limit": state.accounts.iter().map(|a| a.daily_limit as u64).sum::<u64>(),
            }
        },
        "generatedAt": now.to_rfc3339(),
    })
}
