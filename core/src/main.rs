mod catalog;
mod metrics;
mod model;
mod pool;
mod routes;
mod seed;
mod store;
mod upstream;

use axum::{
    middleware,
    routing::{delete, get, patch, post},
    Router,
};
use std::sync::Arc;
use store::App;
use tower_http::cors::{Any, CorsLayer};
use tower_http::trace::TraceLayer;

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "freebuff_core=info,tower_http=warn".into()),
        )
        .init();

    let data_file = std::env::var("DATA_FILE")
        .unwrap_or_else(|_| "data/core.json".to_string());
    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(8787);

    let app = Arc::new(App::load(data_file.into()));

    let internal = Router::new()
        .route("/overview", get(routes::overview))
        .route("/accounts", get(routes::list_accounts).post(routes::create_account))
        .route("/accounts/import", post(routes::import_accounts))
        .route(
            "/accounts/{id}",
            patch(routes::patch_account).delete(routes::delete_account),
        )
        .route("/accounts/{id}/test", post(routes::test_account))
        .route("/keys", get(routes::list_keys).post(routes::create_key))
        .route("/keys/verify", post(routes::verify_key))
        .route("/keys/{id}", delete(routes::revoke_key))
        .route("/requests", get(routes::list_requests))
        .route("/models", get(routes::list_models).post(routes::refresh_models))
        .route("/pool", get(routes::pool_state).patch(routes::patch_pool))
        .route("/settings", get(routes::get_settings).patch(routes::patch_settings))
        .route("/reset", post(routes::reset_demo))
        .route("/activity", get(routes::activity))
        .route("/playground", post(routes::playground))
        .route("/proxy/chat", post(routes::proxy_chat))
        .route_layer(middleware::from_fn_with_state(
            app.clone(),
            routes::internal_auth,
        ));

    let api = Router::new()
        .route("/health", get(routes::health))
        .route("/v1/models", get(routes::list_model_ids))
        .nest("/internal", internal)
        .with_state(app.clone())
        .layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods(Any)
                .allow_headers(Any),
        )
        .layer(TraceLayer::new_for_http());

    let addr = format!("127.0.0.1:{port}");
    let listener = tokio::net::TcpListener::bind(&addr)
        .await
        .unwrap_or_else(|e| panic!("cannot bind {addr}: {e}"));
    tracing::info!("freebuff core listening on http://{addr} (demo mode: {})", app.demo_mode);
    axum::serve(listener, api).await.expect("server error");
}
