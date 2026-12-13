//! Freebuff model catalog.
//!
//! The Freebuff CLI caches the authenticated model catalog it receives after
//! login at `%TEMP%/catalog.json`. We read that cache so the pool's model list
//! mirrors the account's real Freebuff catalog instead of a hard-coded table.

use chrono::Utc;
use serde_json::{json, Value};
use std::path::PathBuf;

pub fn catalog_path() -> PathBuf {
    if let Ok(p) = std::env::var("FREEBUFF_CATALOG_FILE") {
        if !p.trim().is_empty() {
            return PathBuf::from(p);
        }
    }
    std::env::temp_dir().join("catalog.json")
}

/// Map one Freebuff catalog row to the pool's model shape.
fn map_row(row: &Value) -> Option<Value> {
    let id = row.get("key").and_then(Value::as_str)?.trim().to_string();
    if id.is_empty() {
        return None;
    }
    let name = row
        .get("displayName")
        .and_then(Value::as_str)
        .unwrap_or(&id)
        .to_string();
    let tagline = row.get("tagline").and_then(Value::as_str).unwrap_or("");
    let premium = row.get("premium").and_then(Value::as_bool).unwrap_or(false);
    let context = row.get("contextWindow").and_then(Value::as_u64).unwrap_or(0);
    let tier = if premium {
        "pro"
    } else if row.get("recommended").and_then(Value::as_bool).unwrap_or(false) {
        "recommended"
    } else {
        "standard"
    };
    Some(json!({
        "id": id,
        "name": name,
        "provider": "Freebuff",
        "context": context,
        "tier": tier,
        "creditsPer1k": 0.0,
        "description": tagline,
        "speed": tagline,
        "multimodal": row.get("multimodal").and_then(Value::as_bool).unwrap_or(false),
        "premium": premium,
        "access": row.get("access").and_then(Value::as_str).unwrap_or("open"),
        "source": "freebuff-catalog",
    }))
}

/// Read and normalise the CLI catalog cache. Returns None when unavailable.
pub fn load() -> Option<Value> {
    let raw = std::fs::read_to_string(catalog_path()).ok()?;
    let parsed: Value = serde_json::from_str(&raw).ok()?;
    let models = map_catalog(&parsed)?;
    Some(json!({
        "version": parsed.get("version").cloned().unwrap_or(Value::Null),
        "issuedAt": parsed.get("issuedAt").cloned().unwrap_or(Value::Null),
        "fetchedAt": Utc::now().to_rfc3339(),
        "source": "Freebuff CLI catalog",
        "models": models,
    }))
}

pub fn map_catalog(parsed: &Value) -> Option<Vec<Value>> {
    let rows = parsed.get("rows")?.as_array()?;
    let models: Vec<Value> = rows.iter().filter_map(map_row).collect();
    if models.is_empty() {
        None
    } else {
        Some(models)
    }
}
