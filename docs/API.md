# API reference

Base URLs:

- Public gateway: `http://127.0.0.1:8080`
- Rust core (internal only): `http://127.0.0.1:8787`

All console routes are JWT-authenticated with `Authorization: Bearer <accessToken>`.
All machine routes are API-key authenticated with `Authorization: Bearer sk-fb-…` (or `x-api-key`).

---

## Auth

### `POST /api/auth/login`

```json
{ "email": "admin@freebuff.local", "password": "freebuff123" }
```

`200`

```json
{
  "accessToken": "eyJ…",
  "refreshToken": "eyJ…",
  "expiresIn": 1800,
  "tokenType": "Bearer",
  "user": { "id": "usr_…", "email": "admin@freebuff.local", "name": "Pool Operator", "role": "admin" }
}
```

Errors: `400 invalid_request`, `401 invalid_credentials`, `429 rate_limited`.

### `POST /api/auth/refresh`

```json
{ "refreshToken": "eyJ…" }
```

Returns a new pair (rotation). A refresh token is rejected by `requireAuth`.

### `GET /api/auth/me`

Returns the current operator. Requires a valid access token.

### `POST /api/auth/password`

```json
{ "currentPassword": "…", "newPassword": "at-least-8-chars" }
```

### `GET /healthz`

```json
{ "status": "ok", "service": "freebuff-api", "core": "ok", "uptimeSec": 42 }
```

---

## Console data

All routes below are proxied to the Rust core and require a JWT.

### `GET /api/overview?range=24h|7d|30d`

Returns `kpis` (each with `value`, `delta`, `spark`, `unit`), `series`, `models`, `endpoints`, `accounts`, `status`, `recent`, `events`, `pool`, `summary`.

### Accounts

- `GET /api/accounts` → `{ accounts, totals, generatedAt }`
- `POST /api/accounts`

```json
{
  "label": "Nova Studio",
  "email": "ops@example.com",
  "plan": "free",
  "region": "eu-west",
  "sessionToken": "fbs_sess_…",
  "dailyLimit": 1200,
  "weight": 10,
  "priority": 2
}
```

- `PATCH /api/accounts/{id}` — `label`, `enabled`, `status`, `weight`, `priority`, `dailyLimit`, `rpmLimit`, `plan`, `sessionToken`
- `DELETE /api/accounts/{id}`
- `POST /api/accounts/{id}/test` → `{ ok, message, latencyMs, account }`
- `POST /api/accounts/import` → `{ text: "email, token, label\n…" }` → `{ imported, skipped }`

### Keys

- `GET /api/keys`
- `POST /api/keys` → `{ name, limitPerMin, models: ["*"] }` → **returns the plaintext key once**
- `DELETE /api/keys/{id}` (soft revoke)

### Pool

- `GET /api/pool` → strategy, retries, cooldown, accounts with 8×3h timeline buckets, totals
- `PATCH /api/pool` → `{ strategy, retries, cooldownSeconds, healthIntervalSecs }`

### Requests

`GET /api/requests?limit=25&offset=0&status=error&accountId=acc_01&model=solar-pro-4&q=req_`

`status` accepts `ok`, `error`, or an HTTP status such as `429`.
Returns `{ items, total, limit, offset }`.

### Models

`GET /api/models` → `{ models, healthyAccounts }` with 7-day usage and success rate.

### Playground

`POST /api/playground`

```json
{ "model": "deepseek-v4.1-flash", "prompt": "Hello", "accountId": "acc_01" }
```

`accountId` is optional; omit it to let the scheduler choose. Every call is written to the request log with endpoint `/internal/playground`.

### Settings

- `GET /api/settings`
- `PATCH /api/settings` → `{ workspaceName, strategy, demoMode, retries, cooldownSeconds, healthIntervalSecs, autoDisableAfter, defaultDailyLimit }`
- `POST /api/reset` → regenerates the demo fixture

---

## OpenAI-compatible

### `GET /v1/models`

Requires a valid key. Models outside the key allowlist are omitted.

### `POST /v1/chat/completions`

```json
{
  "model": "deepseek-v4.1-flash",
  "messages": [{ "role": "user", "content": "Hello" }],
  "stream": false
}
```

`200`

```json
{
  "id": "chatcmpl-…",
  "object": "chat.completion",
  "created": 1797000000,
  "model": "deepseek-v4.1-flash",
  "choices": [
    { "index": 0, "message": { "role": "assistant", "content": "…" }, "finish_reason": "stop" }
  ],
  "usage": { "prompt_tokens": 8, "completion_tokens": 132, "total_tokens": 140 },
  "system_fingerprint": "fp_freebuff_pool_acc_01"
}
```

Headers:

```
x-pool-account: Northwind Labs
x-pool-account-id: acc_01
x-pool-latency-ms: 750
```

Errors use OpenAI shape:

```json
{ "error": { "message": "…", "type": "invalid_request_error", "code": "model_not_allowed" } }
```

| Status | Code | Cause |
| --- | --- | --- |
| 400 | `stream_unsupported` | `stream: true` |
| 401 | `invalid_api_key` | missing/denied key |
| 403 | `model_not_allowed` | key scope |
| 429 | `rate_limited` / `pool_exhausted` | key RPM or all accounts cooling |
| 502 | `upstream_error` | Freebuff failed |

---

## Internal core

Every call requires `x-internal-token` and is only reachable from the gateway (loopback bind).

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | health + demo mode |
| GET | `/internal/overview` | dashboard aggregates |
| GET/POST | `/internal/accounts` | list / create |
| PATCH/DELETE | `/internal/accounts/{id}` | update / remove |
| POST | `/internal/accounts/{id}/test` | credential probe |
| POST | `/internal/accounts/import` | bulk import |
| GET/POST | `/internal/keys` | list / issue |
| POST | `/internal/keys/verify` | hash lookup for the gateway |
| DELETE | `/internal/keys/{id}` | revoke |
| GET | `/internal/requests` | filtered log |
| GET | `/internal/models` | catalog + usage |
| GET/PATCH | `/internal/pool` | routing config |
| GET/PATCH | `/internal/settings` | workspace config |
| POST | `/internal/playground` | UI chat |
| POST | `/internal/proxy/chat` | API-key chat execution |
| GET | `/internal/activity` | recent events |
| POST | `/internal/reset` | reseed demo |
