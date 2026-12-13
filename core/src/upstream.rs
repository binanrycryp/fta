use crate::model::Account;
use crate::store::App;
use serde_json::{json, Value};
use std::sync::Arc;

/// Validates a stored account token against Freebuff's authenticated model
/// catalog (the same endpoint the Freebuff CLI uses after login).
pub async fn probe_account(app: &Arc<App>, account: &Account) -> Result<String, (u16, String)> {
    // Accounts with their own endpoint are validated against that provider,
    // not against Freebuff.
    if let Some(base) = account
        .base_url
        .as_deref()
        .map(str::trim)
        .filter(|b| !b.is_empty())
    {
        let url = format!("{}/models", base.trim_end_matches('/'));
        let response = app
            .http
            .get(&url)
            .bearer_auth(&account.session_token)
            .header("accept", "application/json")
            .send()
            .await
            .map_err(|e| (502, format!("upstream transport error: {e}")))?;
        let status = response.status().as_u16();
        let text = response
            .text()
            .await
            .map_err(|e| (502, format!("upstream read error: {e}")))?;
        if (200..300).contains(&status) {
            let count = serde_json::from_str::<Value>(&text)
                .ok()
                .and_then(|v| v.get("data").and_then(Value::as_array).map(|rows| rows.len()))
                .unwrap_or(0);
            return Ok(format!(
                "Live probe succeeded · {count} models visible on this provider · API key is valid"
            ));
        }
        let snippet: String = text.chars().take(200).collect();
        let detail = if status == 401 || status == 403 {
            format!("the upstream provider rejected the API key ({status}). Check the key and base URL.")
        } else {
            format!("upstream returned {status}: {snippet}")
        };
        return Err((status, detail));
    }

    let url = std::env::var("FREEBUFF_PROBE_URL").unwrap_or_else(|_| {
        "https://www.codebuff.com/api/v1/freebuff/models".to_string()
    });
    let response = app
        .http
        .get(&url)
        .header("authorization", format!("Bearer {}", account.session_token))
        .header("x-freebuff-catalog-protocol", "1")
        .header("accept", "application/json")
        .send()
        .await
        .map_err(|e| (502, format!("upstream transport error: {e}")))?;

    let status = response.status().as_u16();
    let text = response
        .text()
        .await
        .map_err(|e| (502, format!("upstream read error: {e}")))?;

    if (200..300).contains(&status) {
        let count = serde_json::from_str::<Value>(&text)
            .ok()
            .and_then(|v| v.get("rows").and_then(Value::as_array).map(|rows| rows.len()))
            .unwrap_or(0);
        return Ok(if count > 0 {
            format!("Live probe succeeded · {count} Freebuff models visible · credential is valid")
        } else {
            "Live probe succeeded · credential is valid".to_string()
        });
    }

    let snippet: String = text.chars().take(240).collect();
    let detail = if status == 401 || status == 403 {
        "credential rejected by Freebuff — sign in again with the CLI and re-add this account".to_string()
    } else {
        format!("upstream returned {status}: {snippet}")
    };
    Err((status, detail))
}

pub struct LiveResult {
    pub content: String,
    pub prompt_tokens: u32,
    pub completion_tokens: u32,
}

/// Talks to the FTR account endpoint. FTR does not publish a stable
/// public API, so the base URL and both paths are configurable through the
/// environment (FREEBUFF_BASE_URL / FREEBUFF_CHAT_PATH / FREEBUFF_LOGIN_PATH).
pub async fn live_chat(
    app: &Arc<App>,
    account: &Account,
    model: &str,
    messages: &Value,
) -> Result<LiveResult, (u16, String)> {
    // Accounts can carry their own OpenAI-compatible endpoint. This is the
    // supported way to run Agent Coding against a real model: Freebuff itself
    // only exposes its CLI agent protocol, not an OpenAI-style chat route.
    if let Some(base) = account
        .base_url
        .as_deref()
        .map(str::trim)
        .filter(|b| !b.is_empty())
    {
        return openai_chat(app, account, base, model, messages).await;
    }

    return freebuff_chat(app, account, model, messages).await;
}

/// Freebuff hosted inference: the CLI starts a Codebuff agent run, then posts
/// an OpenAI-compatible chat request carrying `codebuff_metadata.run_id`.
async fn freebuff_chat(
    app: &Arc<App>,
    account: &Account,
    model: &str,
    messages: &Value,
) -> Result<LiveResult, (u16, String)> {
    let base = std::env::var("CODEFBUFF_API_URL")
        .unwrap_or_else(|_| "https://www.codebuff.com".to_string());
    let base = base.trim_end_matches('/').to_string();
    let agent_id = std::env::var("FREEBUFF_AGENT_ID")
        .unwrap_or_else(|_| "base2-free".to_string());

    let cached_run = { app.runs.lock().get(&account.id).cloned() };
    let run_id = match cached_run {
        Some(id) => id,
        None => {
            let run_url = format!("{base}/api/v1/agent-runs");
            let response = app
                .http
                .post(&run_url)
                .bearer_auth(&account.session_token)
                .header("content-type", "application/json")
                .json(&json!({ "action": "START", "agentId": agent_id }))
                .send()
                .await
                .map_err(|e| (502, format!("upstream transport error: {e}")))?;
            let status = response.status().as_u16();
            let body = response
                .text()
                .await
                .map_err(|e| (502, format!("upstream read error: {e}")))?;
            if !(200..300).contains(&status) {
                return Err((
                    status,
                    friendly_freebuff_error(status, &body),
                ));
            }
            let value: Value = serde_json::from_str(&body).map_err(|_| {
                (502, "Freebuff returned a non-JSON run response".to_string())
            })?;
            let id = value
                .get("runId")
                .and_then(Value::as_str)
                .ok_or_else(|| (502, "Freebuff did not return a run id".to_string()))?
                .to_string();
            app.runs.lock().insert(account.id.clone(), id.clone());
            id
        }
    };

    let url = format!("{base}/api/v1/chat/completions");
    let payload = json!({
        "model": model,
        "messages": messages,
        "stream": true,
        "codebuff_metadata": { "run_id": run_id, "client_id": "ftr-pool" },
    });

    let response = app
        .http
        .post(&url)
        .bearer_auth(&account.session_token)
        .header("content-type", "application/json")
        .header("user-agent", "ai-sdk/openai-compatible/ftr-pool")
        .header("accept-encoding", "identity")
        .json(&payload)
        .send()
        .await
        .map_err(|e| (502, format!("upstream transport error: {e}")))?;

    let status = response.status().as_u16();
    let is_sse = response
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .map(|v| v.contains("event-stream"))
        .unwrap_or(false);
    let text = response
        .text()
        .await
        .map_err(|e| (502, format!("upstream read error: {e}")))?;

    if !(200..300).contains(&status) {
        app.runs.lock().remove(&account.id);
        return Err((status, friendly_freebuff_error(status, &text)));
    }

    let content = if is_sse {
        parse_sse_content(&text)
    } else {
        serde_json::from_str::<Value>(&text)
            .ok()
            .and_then(|v| {
                v.pointer("/choices/0/message/content")
                    .and_then(Value::as_str)
                    .map(str::to_string)
            })
            .unwrap_or_default()
    };

    if content.trim().is_empty() {
        return Err((502, "Freebuff returned an empty completion".to_string()));
    }

    let prompt_tokens = crate::pool::approximate_tokens(&messages.to_string());
    let completion_tokens = crate::pool::approximate_tokens(&content);
    Ok(LiveResult {
        content,
        prompt_tokens,
        completion_tokens,
    })
}

fn friendly_freebuff_error(status: u16, body: &str) -> String {
    let snippet: String = body.trim().chars().take(200).collect();
    let expired = status == 401
        || status == 403
        || (status == 404 && snippet.to_lowercase().contains("api key"));
    if expired {
        return format!(
            "Freebuff rejected the session ({status}): {snippet}. Session tokens are short-lived — sign in again with the freebuff CLI and re-run Auto Detect."
        );
    }
    format!("Freebuff returned {status}: {snippet}")
}

fn parse_sse_content(body: &str) -> String {
    let mut out = String::new();
    for line in body.lines() {
        let line = line.trim_start();
        let Some(data) = line.strip_prefix("data:") else {
            continue;
        };
        let data = data.trim();
        if data.is_empty() || data == "[DONE]" {
            continue;
        }
        let Ok(value) = serde_json::from_str::<Value>(data) else {
            continue;
        };
        if let Some(chunk) = value
            .pointer("/choices/0/delta/content")
            .and_then(Value::as_str)
        {
            out.push_str(chunk);
        } else if let Some(chunk) = value
            .pointer("/choices/0/message/content")
            .and_then(Value::as_str)
        {
            out.push_str(chunk);
        } else if let Some(chunk) = value.get("delta").and_then(Value::as_str) {
            out.push_str(chunk);
        }
    }
    out
}

#[allow(dead_code)]
fn legacy_chat_url(app: &Arc<App>) -> String {
    format!(
        "{}{}",
        app.upstream_base.trim_end_matches('/'),
        app.upstream_chat_path
    )
}

#[allow(dead_code)]
async fn legacy_live_chat(
    app: &Arc<App>,
    account: &Account,
    model: &str,
    messages: &Value,
) -> Result<LiveResult, (u16, String)> {
    let url = legacy_chat_url(app);
    let payload = json!({
        "model": model,
        "messages": messages,
        "stream": false,
    });

    let response = app
        .http
        .post(&url)
        .header("authorization", format!("Bearer {}", account.session_token))
        .header("x-freebuff-session", &account.session_token)
        .header(
            "cookie",
            format!(
                "session={0}; freebuff_session={0}; token={0}",
                account.session_token
            ),
        )
        .header("content-type", "application/json")
        .json(&payload)
        .send()
        .await
        .map_err(|e| (502, format!("upstream transport error: {e}")))?;

    let status = response.status().as_u16();
    let text = response
        .text()
        .await
        .map_err(|e| (502, format!("upstream read error: {e}")))?;

    if !(200..300).contains(&status) {
        let trimmed = text.trim_start();
        if trimmed.starts_with("<!DOCTYPE") || trimmed.starts_with("<html") || trimmed.starts_with("<") {
            return Err((
                status,
                "Freebuff answered with an HTML page, not a chat API. Freebuff only exposes its CLI agent protocol; set an upstream base URL on this account (for example an OpenAI-compatible gateway) to run Agent Coding.".to_string(),
            ));
        }
        let snippet: String = text.chars().take(280).collect();
        return Err((status, format!("upstream returned {status}: {snippet}")));
    }

    let value: Value = serde_json::from_str(&text)
        .map_err(|_| (502, "upstream returned a non-JSON body".to_string()))?;

    let content = value
        .pointer("/choices/0/message/content")
        .and_then(|v| v.as_str())
        .or_else(|| value.get("content").and_then(|v| v.as_str()))
        .or_else(|| value.get("text").and_then(|v| v.as_str()))
        .or_else(|| value.pointer("/message/content").and_then(|v| v.as_str()))
        .unwrap_or("")
        .to_string();

    if content.is_empty() {
        return Err((502, "upstream response did not contain assistant content".into()));
    }

    let prompt_tokens = value
        .pointer("/usage/prompt_tokens")
        .and_then(|v| v.as_u64())
        .unwrap_or_else(|| crate::pool::approximate_tokens(&messages.to_string()) as u64) as u32;
    let completion_tokens = value
        .pointer("/usage/completion_tokens")
        .and_then(|v| v.as_u64())
        .unwrap_or_else(|| crate::pool::approximate_tokens(&content) as u64) as u32;

    Ok(LiveResult {
        content,
        prompt_tokens,
        completion_tokens,
    })
}

/// OpenAI-compatible chat completion (`POST {base}/chat/completions`).
async fn openai_chat(
    app: &Arc<App>,
    account: &Account,
    base: &str,
    model: &str,
    messages: &Value,
) -> Result<LiveResult, (u16, String)> {
    let url = format!("{}/chat/completions", base.trim_end_matches('/'));
    let payload = json!({
        "model": model,
        "messages": messages,
        "stream": false,
    });

    let response = app
        .http
        .post(&url)
        .header("authorization", format!("Bearer {}", account.session_token))
        .header("content-type", "application/json")
        .json(&payload)
        .send()
        .await
        .map_err(|e| (502, format!("upstream transport error: {e}")))?;

    let status = response.status().as_u16();
    let text = response
        .text()
        .await
        .map_err(|e| (502, format!("upstream read error: {e}")))?;

    if !(200..300).contains(&status) {
        let snippet: String = text.chars().take(280).collect();
        return Err((status, format!("upstream returned {status}: {snippet}")));
    }

    let value: Value = serde_json::from_str(&text)
        .map_err(|_| (502, "upstream returned a non-JSON body".to_string()))?;

    let content = value
        .pointer("/choices/0/message/content")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    let prompt_tokens = value
        .pointer("/usage/prompt_tokens")
        .and_then(Value::as_u64)
        .unwrap_or_else(|| crate::pool::approximate_tokens(&messages.to_string()) as u64)
        as u32;
    let completion_tokens = value
        .pointer("/usage/completion_tokens")
        .and_then(Value::as_u64)
        .unwrap_or_else(|| crate::pool::approximate_tokens(&content) as u64)
        as u32;

    Ok(LiveResult {
        content,
        prompt_tokens,
        completion_tokens,
    })
}
