use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

/// A pooled FTR account. `session_token` is never serialized to clients,
/// only persisted on disk and used by the upstream adapter.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    pub label: String,
    pub email: String,
    pub plan: String,
    pub region: String,
    pub status: String,
    pub enabled: bool,
    pub priority: u32,
    pub weight: u32,
    pub session_token: String,
    #[serde(default)]
    pub base_url: Option<String>,
    #[serde(default)]
    pub provider_models: Vec<String>,
    pub token_hint: String,
    pub daily_limit: u32,
    pub used_today: u32,
    pub quota_day: String,
    pub rpm_limit: u32,
    pub latency_ms: u32,
    pub success_rate: f64,
    pub requests_total: u64,
    pub errors_total: u64,
    pub last_used_at: Option<DateTime<Utc>>,
    pub last_error: Option<String>,
    pub cooldown_until: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub source: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AccountView {
    pub id: String,
    pub label: String,
    pub email: String,
    pub plan: String,
    pub region: String,
    pub status: String,
    pub enabled: bool,
    pub priority: u32,
    pub weight: u32,
    pub token_hint: String,
    pub base_url: Option<String>,
    pub provider_models: Vec<String>,
    pub daily_limit: u32,
    pub used_today: u32,
    pub rpm_limit: u32,
    pub latency_ms: u32,
    pub success_rate: f64,
    pub requests_total: u64,
    pub errors_total: u64,
    pub last_used_at: Option<DateTime<Utc>>,
    pub last_error: Option<String>,
    pub cooldown_until: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub source: String,
}

impl Account {
    pub fn view(&self) -> AccountView {
        AccountView {
            id: self.id.clone(),
            label: self.label.clone(),
            email: self.email.clone(),
            plan: self.plan.clone(),
            region: self.region.clone(),
            status: self.status.clone(),
            enabled: self.enabled,
            priority: self.priority,
            weight: self.weight,
            token_hint: self.token_hint.clone(),
            base_url: self.base_url.clone(),
            provider_models: self.provider_models.clone(),
            daily_limit: self.daily_limit,
            used_today: self.used_today,
            rpm_limit: self.rpm_limit,
            latency_ms: self.latency_ms,
            success_rate: self.success_rate,
            requests_total: self.requests_total,
            errors_total: self.errors_total,
            last_used_at: self.last_used_at,
            last_error: self.last_error.clone(),
            cooldown_until: self.cooldown_until,
            created_at: self.created_at,
            source: self.source.clone(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ApiKey {
    pub id: String,
    pub name: String,
    pub prefix: String,
    pub hash: String,
    pub created_at: DateTime<Utc>,
    pub last_used_at: Option<DateTime<Utc>>,
    pub revoked: bool,
    pub requests: u64,
    pub limit_per_min: u32,
    pub models: Vec<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ApiKeyView {
    pub id: String,
    pub name: String,
    pub prefix: String,
    pub created_at: DateTime<Utc>,
    pub last_used_at: Option<DateTime<Utc>>,
    pub revoked: bool,
    pub requests: u64,
    pub limit_per_min: u32,
    pub models: Vec<String>,
}

impl ApiKey {
    pub fn view(&self) -> ApiKeyView {
        ApiKeyView {
            id: self.id.clone(),
            name: self.name.clone(),
            prefix: self.prefix.clone(),
            created_at: self.created_at,
            last_used_at: self.last_used_at,
            revoked: self.revoked,
            requests: self.requests,
            limit_per_min: self.limit_per_min,
            models: self.models.clone(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RequestLog {
    pub id: String,
    pub ts: DateTime<Utc>,
    pub account_id: String,
    pub account_label: String,
    pub model: String,
    pub endpoint: String,
    pub status: u16,
    pub ok: bool,
    pub latency_ms: u32,
    pub prompt_tokens: u32,
    pub completion_tokens: u32,
    pub key_id: Option<String>,
    pub key_name: Option<String>,
    pub client: String,
    pub error: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub workspace_name: String,
    pub strategy: String,
    pub demo_mode: bool,
    pub retries: u32,
    pub cooldown_seconds: u32,
    pub health_interval_secs: u32,
    pub auto_disable_after: u32,
    pub default_daily_limit: u32,
    pub max_logs: usize,
    pub updated_at: DateTime<Utc>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct PersistedState {
    pub accounts: Vec<Account>,
    pub keys: Vec<ApiKey>,
    pub logs: Vec<RequestLog>,
    pub settings: Settings,
    pub seeded: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: &'static str,
    pub name: &'static str,
    pub provider: &'static str,
    pub context: u32,
    pub tier: &'static str,
    pub credits_per_1k: f64,
    pub description: &'static str,
    pub speed: &'static str,
}

pub fn model_catalog() -> Vec<ModelInfo> {
    vec![
        ModelInfo {
            id: "deepseek-v4.1-flash",
            name: "DeepSeek V4.1 Flash",
            provider: "DeepSeek",
            context: 128_000,
            tier: "recommended",
            credits_per_1k: 0.0,
            description: "Default FTR picker model. Fast, strong at code edits and tool loops.",
            speed: "fast",
        },
        ModelInfo {
            id: "solar-pro-4",
            name: "Solar Pro 4",
            provider: "Upstage",
            context: 64_000,
            tier: "standard",
            credits_per_1k: 0.0,
            description: "Balanced reasoning model with long-context summarisation and clean JSON output.",
            speed: "balanced",
        },
        ModelInfo {
            id: "solar-mini-4.5",
            name: "Solar Mini 4.5",
            provider: "Upstage",
            context: 32_000,
            tier: "lite",
            credits_per_1k: 0.0,
            description: "Low-latency model for autocomplete, classification and quick subagent calls.",
            speed: "fast",
        },
        ModelInfo {
            id: "qwen3-coder-480b",
            name: "Qwen3 Coder 480B",
            provider: "Alibaba",
            context: 256_000,
            tier: "standard",
            credits_per_1k: 0.0,
            description: "Large coding model with repository-scale context for migrations and reviews.",
            speed: "balanced",
        },
        ModelInfo {
            id: "glm-4.6",
            name: "GLM 4.6",
            provider: "Zhipu",
            context: 200_000,
            tier: "standard",
            credits_per_1k: 0.0,
            description: "General reasoning with reliable structured output and multilingual coverage.",
            speed: "balanced",
        },
        ModelInfo {
            id: "kimi-k2",
            name: "Kimi K2",
            provider: "Moonshot",
            context: 256_000,
            tier: "pro",
            credits_per_1k: 0.0,
            description: "Long-horizon agentic model. Best for multi-step plans and deep research.",
            speed: "slow",
        },
        ModelInfo {
            id: "nemotron-3-nano",
            name: "Nemotron 3 Nano",
            provider: "NVIDIA",
            context: 32_000,
            tier: "lite",
            credits_per_1k: 0.0,
            description: "Small, cheap model for routing, tagging and background summarisation.",
            speed: "fast",
        },
        ModelInfo {
            id: "llama-4.1-70b",
            name: "Llama 4.1 70B",
            provider: "Meta",
            context: 128_000,
            tier: "standard",
            credits_per_1k: 0.0,
            description: "Open-weight workhorse with predictable latency for high-volume pooling.",
            speed: "fast",
        },
    ]
}
