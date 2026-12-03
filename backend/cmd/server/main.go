package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"example.com/trading-platform/backend/internal/config"
	"example.com/trading-platform/backend/internal/simulator"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	url, err := config.DatabaseURL()
	if err != nil {
		return err
	}
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		return errors.New("invalid database configuration")
	}
	defer pool.Close()

	addr := os.Getenv("HTTP_ADDR")
	if addr == "" {
		addr = "127.0.0.1:8080"
	}
	sim := simulator.New(pool, os.Getenv("SECURE_COOKIES") == "1")
	if err := sim.ConfigureTrustedProxies(os.Getenv("TRUSTED_PROXY_CIDRS")); err != nil {
		return err
	}
	calibrationCtx, cancelCalibration := context.WithTimeout(ctx, 10*time.Second)
	calibrationErr := sim.LoadOTCCalibration(calibrationCtx)
	cancelCalibration()
	if calibrationErr != nil {
		return errors.New("could not load OTC calibration; apply database migrations before starting")
	}
	otcIDs := simulator.OTCInstrumentIDs()
	router := routes(func(ctx context.Context) error {
		var ready bool
		err := pool.QueryRow(ctx, `SELECT to_regclass('simulator.pending_orders') IS NOT NULL AND to_regclass('simulator.otc_fast_minutes') IS NOT NULL AND to_regclass('simulator.admin_actions') IS NOT NULL
			AND to_regclass('simulator.accounts_current_email_key') IS NOT NULL
			AND to_regclass('simulator.admin_login_limits') IS NOT NULL AND (
			SELECT count(*) FROM simulator.instrument_policies
			WHERE instrument = ANY($1::text[])
		) = cardinality($1::text[])`, otcIDs).Scan(&ready)
		if err == nil && !ready {
			return errors.New("database migrations required")
		}
		return err
	})
	sim.Routes(router)
	if dir := os.Getenv("STATIC_DIR"); dir != "" {
		if _, err := os.Stat(filepath.Join(dir, "index.html")); err != nil {
			return err
		}
		site := http.FileServer(http.Dir(dir))
		router.Get("/*", func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Path {
			case "/chart-demo", "/trade", "/login", "/register", "/profile", "/admin", "/admin/login", "/wallet/deposit", "/wallet/withdraw":
				r.URL.Path = "/"
			}
			if r.URL.Path != "/" && !strings.HasPrefix(r.URL.Path, "/assets/") {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' wss:; frame-ancestors 'none'; base-uri 'none'")
			site.ServeHTTP(w, r)
		})
	}
	if metricsAddr := os.Getenv("METRICS_ADDR"); metricsAddr != "" {
		host, _, err := net.SplitHostPort(metricsAddr)
		if err != nil || !net.ParseIP(host).IsLoopback() {
			return errors.New("METRICS_ADDR must use a loopback IP and port")
		}
		listener, err := net.Listen("tcp", metricsAddr)
		if err != nil {
			return err
		}
		defer listener.Close()
		metricsMux := http.NewServeMux()
		metricsMux.HandleFunc("GET /metrics", sim.Metrics)
		metricsServer := &http.Server{Handler: metricsMux, ReadHeaderTimeout: 3 * time.Second, WriteTimeout: 5 * time.Second}
		defer metricsServer.Close()
		go func() {
			if err := metricsServer.Serve(listener); !errors.Is(err, http.ErrServerClosed) {
				log.Printf("metrics server: %v", err)
			}
		}()
	}
	go sim.RunMarketFeed(ctx)
	go sim.RunOrders(ctx)
	go sim.RunSettlement(ctx)
	go sim.SessionsCleanup(ctx)
	server := &http.Server{
		Addr: addr,
		Handler: sim.Measure(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("Referrer-Policy", "no-referrer")
			router.ServeHTTP(w, r)
		})),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	done := make(chan error, 1)
	go func() {
		log.Printf("API listening on %s", addr)
		done <- server.ListenAndServe()
	}()

	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		return server.Shutdown(shutdownCtx)
	}
}

func routes(checkDatabase func(context.Context) error) *chi.Mux {
	router := chi.NewRouter()
	router.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		writeStatus(w, http.StatusOK, "ok")
	})
	readiness := func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if err := checkDatabase(ctx); err != nil {
			writeStatus(w, http.StatusServiceUnavailable, "unavailable")
			return
		}
		writeStatus(w, http.StatusOK, "ready")
	}
	router.Get("/readyz", readiness)
	router.Get("/api/v1/status", readiness)
	return router
}

func writeStatus(w http.ResponseWriter, code int, status string) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(code)
	if err := json.NewEncoder(w).Encode(map[string]string{"status": status}); err != nil {
		log.Printf("write status response: %v", err)
	}
}
