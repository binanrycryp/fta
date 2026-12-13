package main

import (
	"context"
	"encoding/json"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

type Config struct {
	Addr          string
	CoreURL       string
	InternalToken string
	JWTSecret     string
	AccessTTL     time.Duration
	RefreshTTL    time.Duration
	WebDist       string
	UsersFile     string
	DemoEmail     string
	DemoPassword  string
}

type Server struct {
	cfg          Config
	jwt          *JWTManager
	users        *UserStore
	httpClient   *http.Client
	loginLimiter *RateLimiter
	keyLimiter   *RateLimiter
	started      time.Time
}

type contextKey string

const userContextKey contextKey = "user"

func NewServer(cfg Config, users *UserStore) *Server {
	return &Server{
		cfg:     cfg,
		jwt:     NewJWTManager(cfg.JWTSecret, cfg.AccessTTL, cfg.RefreshTTL),
		users:   users,
		started: time.Now(),
		httpClient: &http.Client{
			Timeout: 90 * time.Second,
			Transport: &http.Transport{
				MaxIdleConns:        100,
				MaxIdleConnsPerHost: 20,
				IdleConnTimeout:     60 * time.Second,
			},
		},
		loginLimiter: NewRateLimiter(),
		keyLimiter:   NewRateLimiter(),
	}
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]any{
		"error": map[string]string{"code": code, "message": message},
	})
}

func writeOpenAIError(w http.ResponseWriter, status int, code, message string) {
	writeJSON(w, status, map[string]any{
		"error": map[string]string{
			"message": message,
			"type":    "invalid_request_error",
			"code":    code,
		},
	})
}

func decodeJSON(r *http.Request, dst any) error {
	dec := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 2<<20))
	dec.DisallowUnknownFields()
	return dec.Decode(dst)
}

func requestIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func publicUser(u User) map[string]any {
	return map[string]any{
		"id":        u.ID,
		"email":     u.Email,
		"name":      u.Name,
		"role":      u.Role,
		"createdAt": u.CreatedAt,
	}
}

// ---------------------------------------------------------------------------
// auth middleware / handlers
// ---------------------------------------------------------------------------

func (s *Server) requireAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		header := r.Header.Get("Authorization")
		if !strings.HasPrefix(header, "Bearer ") {
			writeError(w, http.StatusUnauthorized, "unauthorized", "missing bearer token")
			return
		}
		claims, err := s.jwt.verify(strings.TrimSpace(strings.TrimPrefix(header, "Bearer ")))
		if err != nil {
			writeError(w, http.StatusUnauthorized, "invalid_token", err.Error())
			return
		}
		if claims.Typ != "access" {
			writeError(w, http.StatusUnauthorized, "invalid_token", "refresh token cannot be used here")
			return
		}
		user, ok := s.users.ByID(claims.Sub)
		if !ok {
			writeError(w, http.StatusUnauthorized, "invalid_token", "user no longer exists")
			return
		}
		ctx := context.WithValue(r.Context(), userContextKey, user)
		next(w, r.WithContext(ctx))
	}
}

func userFrom(r *http.Request) User {
	u, _ := r.Context().Value(userContextKey).(User)
	return u
}

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "use POST")
		return
	}
	allowed, retry := s.loginLimiter.Allow("login:"+requestIP(r), 12, 5*time.Minute)
	if !allowed {
		w.Header().Set("Retry-After", strconv.Itoa(retry))
		writeError(w, http.StatusTooManyRequests, "rate_limited", "too many sign-in attempts, try again shortly")
		return
	}
	var req loginRequest
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "invalid JSON body")
		return
	}
	req.Email = strings.TrimSpace(strings.ToLower(req.Email))
	if req.Email == "" || req.Password == "" {
		writeError(w, http.StatusBadRequest, "invalid_request", "email and password are required")
		return
	}

	user, ok := s.users.ByEmail(req.Email)
	if !ok {
		// Constant-ish work for unknown accounts so the endpoint is not a user oracle.
		verifyPassword(req.Password, "00000000000000000000000000000000", strings.Repeat("0", 64))
		writeError(w, http.StatusUnauthorized, "invalid_credentials", "email or password is incorrect")
		return
	}
	if !verifyPassword(req.Password, user.Salt, user.Hash) {
		writeError(w, http.StatusUnauthorized, "invalid_credentials", "email or password is incorrect")
		return
	}

	access, refresh, expiresIn, err := s.jwt.issuePair(user)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "token_error", "could not issue tokens")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"accessToken":  access,
		"refreshToken": refresh,
		"expiresIn":    expiresIn,
		"tokenType":    "Bearer",
		"user":         publicUser(user),
	})
}

func (s *Server) handleRefresh(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "use POST")
		return
	}
	var body struct {
		RefreshToken string `json:"refreshToken"`
	}
	if err := decodeJSON(r, &body); err != nil || body.RefreshToken == "" {
		writeError(w, http.StatusBadRequest, "invalid_request", "refreshToken is required")
		return
	}
	claims, err := s.jwt.verify(body.RefreshToken)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "invalid_token", "refresh token expired or invalid")
		return
	}
	if claims.Typ != "refresh" {
		writeError(w, http.StatusUnauthorized, "invalid_token", "not a refresh token")
		return
	}
	user, ok := s.users.ByID(claims.Sub)
	if !ok {
		writeError(w, http.StatusUnauthorized, "invalid_token", "user no longer exists")
		return
	}
	access, refresh, expiresIn, err := s.jwt.issuePair(user)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "token_error", "could not rotate tokens")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"accessToken":  access,
		"refreshToken": refresh,
		"expiresIn":    expiresIn,
		"tokenType":    "Bearer",
		"user":         publicUser(user),
	})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"user": publicUser(userFrom(r))})
}

func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleChangePassword(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "use POST")
		return
	}
	var body struct {
		Current string `json:"currentPassword"`
		Next    string `json:"newPassword"`
	}
	if err := decodeJSON(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_request", "invalid JSON body")
		return
	}
	user := userFrom(r)
	if err := s.users.ChangePassword(user.ID, body.Current, body.Next); err != nil {
		writeError(w, http.StatusBadRequest, "password_change_failed", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// ---------------------------------------------------------------------------
// core proxy
// ---------------------------------------------------------------------------

func (s *Server) coreURL(path string) string {
	return strings.TrimRight(s.cfg.CoreURL, "/") + path
}

func (s *Server) coreRequest(ctx context.Context, method, path string, body io.Reader, extra map[string]string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, method, s.coreURL(path), body)
	if err != nil {
		return nil, err
	}
	req.Header.Set("x-internal-token", s.cfg.InternalToken)
	if body != nil {
		req.Header.Set("content-type", "application/json")
	}
	for k, v := range extra {
		req.Header.Set(k, v)
	}
	return s.httpClient.Do(req)
}

var allowedProxyPrefixes = []string{
	"/overview", "/accounts", "/keys", "/requests", "/models",
	"/pool", "/settings", "/activity", "/playground", "/reset",
}

func (s *Server) handleCoreProxy(w http.ResponseWriter, r *http.Request) {
	path := strings.TrimPrefix(r.URL.Path, "/api")
	allowed := false
	for _, prefix := range allowedProxyPrefixes {
		if path == prefix || strings.HasPrefix(path, prefix+"/") || strings.HasPrefix(path, prefix+"?") {
			allowed = true
			break
		}
	}
	if !allowed {
		writeError(w, http.StatusNotFound, "not_found", "unknown API route")
		return
	}

	target := "/internal" + path
	if r.URL.RawQuery != "" {
		target += "?" + r.URL.RawQuery
	}

	var body io.Reader
	if r.Method == http.MethodPost || r.Method == http.MethodPatch || r.Method == http.MethodPut {
		body = http.MaxBytesReader(w, r.Body, 2<<20)
	}

	user := userFrom(r)
	reqID := randomHex(6)
	resp, err := s.coreRequest(r.Context(), r.Method, target, body, map[string]string{
		"x-user-email": user.Email,
		"x-request-id": reqID,
	})
	if err != nil {
		log.Printf("core proxy error (%s %s): %v", r.Method, target, err)
		writeError(w, http.StatusBadGateway, "core_unavailable", "the Rust pool core is not reachable")
		return
	}
	defer resp.Body.Close()

	for _, h := range []string{"content-type", "cache-control"} {
		if v := resp.Header.Get(h); v != "" {
			w.Header().Set(h, v)
		}
	}
	w.Header().Set("x-request-id", reqID)
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, io.LimitReader(resp.Body, 16<<20))
}

// ---------------------------------------------------------------------------
// OpenAI-compatible gateway
// ---------------------------------------------------------------------------

type keyVerification struct {
	Valid  bool   `json:"valid"`
	Reason string `json:"reason"`
	Key    struct {
		ID          string   `json:"id"`
		Name        string   `json:"name"`
		LimitPerMin int      `json:"limitPerMin"`
		Models      []string `json:"models"`
	} `json:"key"`
}

func bearerKey(r *http.Request) string {
	header := r.Header.Get("Authorization")
	if strings.HasPrefix(header, "Bearer ") {
		return strings.TrimSpace(strings.TrimPrefix(header, "Bearer "))
	}
	if k := r.Header.Get("x-api-key"); k != "" {
		return strings.TrimSpace(k)
	}
	return ""
}

func (s *Server) verifyAPIKey(r *http.Request, raw string) (*keyVerification, int, string) {
	if raw == "" {
		return nil, http.StatusUnauthorized, "missing API key"
	}
	payload, _ := json.Marshal(map[string]string{"key": raw})
	resp, err := s.coreRequest(r.Context(), http.MethodPost, "/internal/keys/verify", strings.NewReader(string(payload)), nil)
	if err != nil {
		return nil, http.StatusBadGateway, "pool core is unreachable"
	}
	defer resp.Body.Close()
	var out keyVerification
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&out); err != nil {
		return nil, http.StatusBadGateway, "pool core returned an invalid response"
	}
	if !out.Valid {
		reason := "the provided API key is not valid"
		if out.Reason == "key_revoked" {
			reason = "this API key has been revoked"
		}
		return nil, http.StatusUnauthorized, reason
	}
	return &out, http.StatusOK, ""
}

func (s *Server) authenticateKey(r *http.Request) (*keyVerification, int, string) {
	return s.verifyAPIKey(r, bearerKey(r))
}

func keyAllowsModel(v *keyVerification, model string) bool {
	for _, m := range v.Key.Models {
		if m == "*" || m == model {
			return true
		}
	}
	return false
}

func (s *Server) handleModels(w http.ResponseWriter, r *http.Request) {
	verify, status, msg := s.authenticateKey(r)
	if verify == nil {
		writeOpenAIError(w, status, "invalid_api_key", msg)
		return
	}
	resp, err := s.coreRequest(r.Context(), http.MethodGet, "/internal/models", nil, nil)
	if err != nil {
		writeOpenAIError(w, http.StatusBadGateway, "core_unavailable", "pool core is unreachable")
		return
	}
	defer resp.Body.Close()
	var core struct {
		Models []struct {
			ID       string `json:"id"`
			Provider string `json:"provider"`
			Context  int    `json:"context"`
		} `json:"models"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 2<<20)).Decode(&core); err != nil {
		writeOpenAIError(w, http.StatusBadGateway, "core_unavailable", "could not read model catalog")
		return
	}
	data := make([]map[string]any, 0, len(core.Models))
	for _, m := range core.Models {
		if !keyAllowsModel(verify, m.ID) {
			continue
		}
		data = append(data, map[string]any{
			"id":             m.ID,
			"object":         "model",
			"owned_by":       m.Provider,
			"context_window": m.Context,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"object": "list", "data": data})
}

func (s *Server) handleChatCompletions(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeOpenAIError(w, http.StatusMethodNotAllowed, "method_not_allowed", "use POST")
		return
	}
	verify, status, msg := s.authenticateKey(r)
	if verify == nil {
		writeOpenAIError(w, status, "invalid_api_key", msg)
		return
	}

	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4<<20))
	if err != nil {
		writeOpenAIError(w, http.StatusRequestEntityTooLarge, "payload_too_large", "request body is too large")
		return
	}
	var payload struct {
		Model    string          `json:"model"`
		Stream   bool            `json:"stream"`
		Messages json.RawMessage `json:"messages"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		writeOpenAIError(w, http.StatusBadRequest, "invalid_request", "invalid JSON body")
		return
	}
	if strings.TrimSpace(payload.Model) == "" {
		writeOpenAIError(w, http.StatusBadRequest, "invalid_request", "`model` is required")
		return
	}
	if !keyAllowsModel(verify, payload.Model) {
		writeOpenAIError(w, http.StatusForbidden, "model_not_allowed", "this API key is not allowed to use "+payload.Model)
		return
	}
	if payload.Stream {
		writeOpenAIError(w, http.StatusBadRequest, "stream_unsupported", "this pool gateway currently supports stream=false")
		return
	}

	if allowed, retry := s.keyLimiter.Allow(verify.Key.ID, verify.Key.LimitPerMin, time.Minute); !allowed {
		w.Header().Set("Retry-After", strconv.Itoa(retry))
		writeOpenAIError(w, http.StatusTooManyRequests, "rate_limited", "API key rate limit exceeded")
		return
	}

	client := r.Header.Get("User-Agent")
	if client == "" {
		client = "api"
	}
	extra := map[string]string{
		"x-key-id":   verify.Key.ID,
		"x-key-name": verify.Key.Name,
		"x-client":   client,
	}
	resp, err := s.coreRequest(r.Context(), http.MethodPost, "/internal/proxy/chat", strings.NewReader(string(raw)), extra)
	if err != nil {
		writeOpenAIError(w, http.StatusBadGateway, "core_unavailable", "the Rust pool core is unreachable")
		return
	}
	defer resp.Body.Close()

	for _, h := range []string{"x-pool-account-id", "x-pool-account", "x-pool-latency-ms", "content-type"} {
		if v := resp.Header.Get(h); v != "" {
			w.Header().Set(h, v)
		}
	}
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, io.LimitReader(resp.Body, 8<<20))
}

func (s *Server) handleOpenAI404(w http.ResponseWriter, r *http.Request) {
	writeOpenAIError(w, http.StatusNotFound, "not_found", "unknown OpenAI-compatible route")
}

// ---------------------------------------------------------------------------
// misc
// ---------------------------------------------------------------------------

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	coreStatus := "down"
	core, err := s.coreRequest(r.Context(), http.MethodGet, "/health", nil, nil)
	if err == nil {
		core.Body.Close()
		if core.StatusCode == http.StatusOK {
			coreStatus = "ok"
		}
	}
	status := http.StatusOK
	if coreStatus != "ok" {
		status = http.StatusServiceUnavailable
	}
	writeJSON(w, status, map[string]any{
		"status":    map[bool]string{true: "ok", false: "degraded"}[coreStatus == "ok"],
		"service":   "freebuff-api",
		"core":      coreStatus,
		"uptimeSec": int(time.Since(s.started).Seconds()),
		"time":      time.Now().UTC(),
	})
}

func (s *Server) handleStatic(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.NotFound(w, r)
		return
	}
	clean := filepath.Clean(strings.TrimPrefix(r.URL.Path, "/"))
	if clean == "." || clean == "" {
		clean = "index.html"
	}
	if strings.Contains(clean, "..") {
		http.NotFound(w, r)
		return
	}
	file := filepath.Join(s.cfg.WebDist, clean)
	if info, err := os.Stat(file); err == nil && !info.IsDir() {
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		http.ServeFile(w, r, file)
		return
	}
	index := filepath.Join(s.cfg.WebDist, "index.html")
	if _, err := os.Stat(index); err != nil {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, `<!doctype html><title>Freebuff Pool</title>
<body style="font:15px/1.6 system-ui;background:#fafafa;color:#111;padding:48px">
<h1 style="font-size:20px">Freebuff Pool API is running</h1>
<p>The React console has not been built yet. Run <code>npm install && npm run build</code> in <code>web/</code>, or start the Vite dev server on port 5173.</p>
<p>API health: <a href="/healthz">/healthz</a></p></body>`)
		return
	}
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeFile(w, r, index)
}

// ---------------------------------------------------------------------------
// rate limiter
// ---------------------------------------------------------------------------

type rlWindow struct {
	used  int
	reset time.Time
}

type RateLimiter struct {
	mu      sync.Mutex
	windows map[string]*rlWindow
}

func NewRateLimiter() *RateLimiter {
	return &RateLimiter{windows: map[string]*rlWindow{}}
}

func (l *RateLimiter) Allow(key string, limit int, window time.Duration) (bool, int) {
	if limit <= 0 {
		return true, 0
	}
	now := time.Now()
	l.mu.Lock()
	defer l.mu.Unlock()
	if len(l.windows) > 10000 {
		for k, w := range l.windows {
			if now.After(w.reset) {
				delete(l.windows, k)
			}
		}
	}
	w, ok := l.windows[key]
	if !ok || now.After(w.reset) {
		w = &rlWindow{used: 0, reset: now.Add(window)}
		l.windows[key] = w
	}
	if w.used >= limit {
		secs := int(w.reset.Sub(now).Seconds()) + 1
		if secs < 1 {
			secs = 1
		}
		return false, secs
	}
	w.used++
	return true, 0
}
