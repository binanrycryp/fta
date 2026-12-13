use crate::model::{ApiKey, PersistedState, RequestLog, Settings};
use crate::seed::{seed_empty, seed_state};
use parking_lot::Mutex;
use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;

pub struct State {
    pub accounts: Vec<crate::model::Account>,
    pub keys: Vec<ApiKey>,
    pub logs: VecDeque<RequestLog>,
    pub settings: Settings,
    pub rr: HashMap<String, f64>,
    pub seq: u64,
    pub seeded: bool,
}

impl State {
    pub fn persisted(&self) -> PersistedState {
        PersistedState {
            accounts: self.accounts.clone(),
            keys: self.keys.clone(),
            logs: self.logs.iter().cloned().collect(),
            settings: self.settings.clone(),
            seeded: self.seeded,
        }
    }
}

pub struct App {
    pub state: Mutex<State>,
    pub data_file: PathBuf,
    pub internal_token: String,
    pub http: reqwest::Client,
    pub upstream_base: String,
    pub upstream_chat_path: String,
    pub upstream_login_path: String,
    pub demo_mode: bool,
    /// Models mirrored from the Freebuff CLI catalog (refreshed on demand).
    pub catalog: Mutex<Option<serde_json::Value>>,
    /// Active Codebuff agent runs per account (`account_id -> run_id`).
    pub runs: Mutex<std::collections::HashMap<String, String>>,
}

impl App {
    pub fn load(data_file: PathBuf) -> Self {
        let internal_token = std::env::var("INTERNAL_TOKEN")
            .unwrap_or_else(|_| "dev-internal-token".to_string());
        let demo_env = std::env::var("DEMO_MODE").ok();
        let upstream_base = std::env::var("FREEBUFF_BASE_URL")
            .unwrap_or_else(|_| "https://freebuff.com".to_string());
        let upstream_chat_path = std::env::var("FREEBUFF_CHAT_PATH")
            .unwrap_or_else(|_| "/api/agent/chat".to_string());
        let upstream_login_path = std::env::var("FREEBUFF_LOGIN_PATH")
            .unwrap_or_else(|_| "/api/auth/login".to_string());

        let loaded: Option<PersistedState> = std::fs::read_to_string(&data_file)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok());

        let (state, demo_mode) = match loaded {
            Some(p) => {
                let demo = match demo_env.as_deref() {
                    Some("false") | Some("0") => false,
                    Some("true") | Some("1") => true,
                    _ => p.settings.demo_mode,
                };
                (
                    State {
                        accounts: p.accounts,
                        keys: p.keys,
                        logs: p.logs.into(),
                        settings: Settings {
                            demo_mode: demo,
                            ..p.settings
                        },
                        rr: HashMap::new(),
                        seq: 0,
                        seeded: p.seeded,
                    },
                    demo,
                )
            }
            None => {
                let demo = match demo_env.as_deref() {
                    Some("false") | Some("0") => false,
                    _ => true,
                };
                let mut s = if demo { seed_state() } else { seed_empty() };
                s.settings.demo_mode = demo;
                (s, demo)
            }
        };

        let http = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(75))
            .user_agent("FTRPool/1.0 (+self-hosted)")
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        let app = App {
            state: Mutex::new(state),
            data_file,
            internal_token,
            http,
            upstream_base,
            upstream_chat_path,
            upstream_login_path,
            demo_mode,
            catalog: Mutex::new(crate::catalog::load()),
            runs: Mutex::new(std::collections::HashMap::new()),
        };
        app.save();
        app
    }

    pub fn save(&self) {
        let state = self.state.lock();
        let persisted = state.persisted();
        if let Some(parent) = self.data_file.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let json = match serde_json::to_string(&persisted) {
            Ok(j) => j,
            Err(e) => {
                tracing::error!("failed to serialise state: {e}");
                return;
            }
        };
        let tmp = self.data_file.with_extension("json.tmp");
        if let Err(e) = std::fs::write(&tmp, json) {
            tracing::error!("failed to write state: {e}");
            return;
        }
        if let Err(e) = std::fs::rename(&tmp, &self.data_file) {
            tracing::error!("failed to swap state file: {e}");
        }
    }
}
