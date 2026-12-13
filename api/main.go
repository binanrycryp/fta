package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

func env(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func main() {
	cfg := Config{
		Addr:          env("ADDR", "127.0.0.1:8080"),
		CoreURL:       env("CORE_URL", "http://127.0.0.1:8787"),
		InternalToken: env("INTERNAL_TOKEN", "dev-internal-token"),
		JWTSecret:     env("JWT_SECRET", "dev-jwt-secret-change-me-in-production"),
		WebDist:       env("WEB_DIST", "web/dist"),
		UsersFile:     env("USERS_FILE", "data/users.json"),
		DemoEmail:     env("DEMO_EMAIL", "rememberbinary@free.com"),
		DemoPassword:  env("DEMO_PASSWORD", "rememberbinary"),
	}
	cfg.AccessTTL = parseDuration(env("ACCESS_TTL", "30m"), 30*time.Minute)
	cfg.RefreshTTL = parseDuration(env("REFRESH_TTL", "168h"), 168*time.Hour)

	if err := os.MkdirAll(filepath.Dir(cfg.UsersFile), 0o755); err != nil {
		log.Fatalf("cannot create data directory: %v", err)
	}
	users, err := LoadUsers(cfg.UsersFile, cfg.DemoEmail, cfg.DemoPassword)
	if err != nil {
		log.Fatalf("cannot load users: %v", err)
	}
	srv := NewServer(cfg, users)

	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", srv.handleHealth)
	mux.HandleFunc("/api/auth/login", srv.handleLogin)
	mux.HandleFunc("/api/auth/refresh", srv.handleRefresh)
	mux.HandleFunc("/api/auth/me", srv.requireAuth(srv.handleMe))
	mux.HandleFunc("/api/auth/logout", srv.requireAuth(srv.handleLogout))
	mux.HandleFunc("/api/auth/password", srv.requireAuth(srv.handleChangePassword))
	mux.HandleFunc("/api/market/orderflow", srv.requireAuth(srv.handleMarketOrderflow))
	mux.HandleFunc("/api/", srv.requireAuth(srv.handleCoreProxy))
	mux.HandleFunc("/v1/models", srv.handleModels)
	mux.HandleFunc("/v1/chat/completions", srv.handleChatCompletions)
	mux.HandleFunc("/v1/", srv.handleOpenAI404)
	mux.HandleFunc("/", srv.handleStatic)

	handler := withRecover(withLogging(withCORS(withSecurityHeaders(mux))))

	httpServer := &http.Server{
		Addr:              cfg.Addr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      120 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	go func() {
		log.Printf("freebuff API listening on http://%s (core: %s)", cfg.Addr, cfg.CoreURL)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("server error: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = httpServer.Shutdown(ctx)
	log.Println("freebuff API stopped")
}

func parseDuration(raw string, fallback time.Duration) time.Duration {
	d, err := time.ParseDuration(raw)
	if err != nil || d <= 0 {
		return fallback
	}
	return d
}

type statusRecorder struct {
	http.ResponseWriter
	status int
	bytes  int
}

func (r *statusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

func (r *statusRecorder) Write(b []byte) (int, error) {
	if r.status == 0 {
		r.status = http.StatusOK
	}
	n, err := r.ResponseWriter.Write(b)
	r.bytes += n
	return n, err
}

func withLogging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &statusRecorder{ResponseWriter: w}
		next.ServeHTTP(rec, r)
		if rec.status == 0 {
			rec.status = http.StatusOK
		}
		// Only log API traffic to keep the console useful.
		if strings.HasPrefix(r.URL.Path, "/api") || strings.HasPrefix(r.URL.Path, "/v1") || r.URL.Path == "/healthz" {
			log.Printf("%s %s %d %dB %s", r.Method, r.URL.Path, rec.status, rec.bytes, time.Since(start).Round(time.Millisecond))
		}
	})
}

func withRecover(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if rec := recover(); rec != nil {
				log.Printf("panic serving %s: %v", r.URL.Path, rec)
				writeError(w, http.StatusInternalServerError, "internal_error", "unexpected server error")
			}
		}()
		next.ServeHTTP(w, r)
	})
}

func withSecurityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		next.ServeHTTP(w, r)
	})
}

func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" && allowedOrigin(origin) {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-API-Key")
			w.Header().Set("Access-Control-Max-Age", "600")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func allowedOrigin(origin string) bool {
	switch origin {
	case "http://127.0.0.1:5173", "http://localhost:5173", "http://127.0.0.1:4173", "http://localhost:4173":
		return true
	}
	return false
}
