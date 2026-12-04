package simulator

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type Service struct {
	marketCache      marketCache
	calibrationStart int64
	db               *pgxpool.Pool
	now              func() time.Time
	secure           bool
	wsSlots          chan struct{}
	metrics          metrics
	settlementWake   chan struct{}
	authSlots        chan struct{}
	authMu           sync.Mutex
	authWindow       time.Time
	authCount        int
	trustedProxies   []netip.Prefix
}

func New(db *pgxpool.Pool, secure bool) *Service {
	return &Service{db: db, now: time.Now, settlementWake: make(chan struct{}, 1), secure: secure, authSlots: make(chan struct{}, 4), wsSlots: make(chan struct{}, 512)}
}

// LoadOTCCalibration must run before the market feed or routes start.
func (s *Service) LoadOTCCalibration(ctx context.Context) error {
	// Choose the boundary once on first startup, so a delayed deploy or restart
	// cannot reinterpret any minute archived by the previous model.
	_, err := s.db.Exec(ctx, `INSERT INTO simulator.otc_calibration (version, start_second)
		SELECT $1, CASE WHEN EXISTS (SELECT 1 FROM simulator.otc_fast_minutes)
			OR EXISTS (SELECT 1 FROM simulator.predictions)
			OR EXISTS (SELECT 1 FROM simulator.pending_orders)
		THEN (extract(epoch FROM clock_timestamp())::bigint / 300 + 2) * 300
		ELSE (extract(epoch FROM clock_timestamp())::bigint / 300) * 300 - $2::bigint
		END ON CONFLICT (version) DO NOTHING`, otcCalibratedVersion, otcTransitionSeconds)
	if err != nil {
		return err
	}
	return s.db.QueryRow(ctx, "SELECT start_second FROM simulator.otc_calibration WHERE version=$1", otcCalibratedVersion).
		Scan(&s.calibrationStart)
}

func (s *Service) Routes(r interface{ Handle(string, http.Handler) }) {
	mux := http.NewServeMux()
	s.route(mux, "GET /api/v1/instruments", s.listInstruments)
	s.route(mux, "GET /api/v1/instruments/{id}/candles", s.marketHistory)
	s.route(mux, "GET /ws/market/{id}", s.marketSocket)
	s.route(mux, "GET /ws/account", s.accountSocket)
	s.route(mux, "POST /api/v1/auth/demo", s.demo)
	s.route(mux, "POST /api/v1/auth/register", s.register)
	s.route(mux, "POST /api/v1/auth/login", s.login)
	s.route(mux, "POST /api/v1/admin/login", s.adminLogin)
	s.route(mux, "POST /api/v1/auth/logout", s.logout)
	s.route(mux, "PUT /api/v1/trading-accounts/selected", s.selectTradingAccount)
	s.route(mux, "GET /api/v1/trading-accounts", s.tradingAccounts)
	s.route(mux, "GET /api/v1/me", s.me)
	s.route(mux, "DELETE /api/v1/me", s.closeOwnAccount)
	s.route(mux, "GET /api/v1/auth/sessions", s.sessions)
	s.route(mux, "DELETE /api/v1/auth/sessions/{id}", s.revokeSession)
	s.route(mux, "GET /api/v1/wallet", s.wallet)
	s.route(mux, "GET /api/v1/sale-quotes", s.saleQuotes)
	s.route(mux, "POST /api/v1/predictions/{id}/sell", s.sellTrade)
	s.route(mux, "GET /api/v1/predictions/{id}", s.predictionDetail)
	s.route(mux, "POST /api/v1/admin/customers", s.createCustomer)
	s.route(mux, "POST /api/v1/admin/customers/{id}/credit", s.creditCustomer)
	s.route(mux, "DELETE /api/v1/admin/customers/{id}", s.deleteCustomer)
	s.route(mux, "GET /api/v1/admin/transactions", s.adminTransactions)
	s.route(mux, "GET /api/v1/admin/trades", s.adminTrades)
	s.route(mux, "GET /api/v1/admin/actions", s.adminActions)
	s.route(mux, "GET /api/v1/admin/customers", s.customers)
	s.route(mux, "POST /api/v1/admin/customers/{id}/restrictions", s.changeRestriction)
	s.route(mux, "GET /api/v1/admin/customer-audit", s.customerAudit)
	s.route(mux, "GET /api/v1/admin/overview", s.overview)
	s.route(mux, "GET /api/v1/admin/exposure", s.exposure)
	s.route(mux, "GET /api/v1/wallet/transactions", s.ledger)
	s.route(mux, "POST /api/v1/wallet/reset", s.resetWallet)
	s.route(mux, "GET /api/v1/predictions", s.listPredictions)
	s.route(mux, "POST /api/v1/orders", s.scheduleOrder)
	s.route(mux, "GET /api/v1/orders", s.orders)
	s.route(mux, "DELETE /api/v1/orders/{id}", s.cancelOrder)
	s.route(mux, "POST /api/v1/predictions", s.placePrediction)
	s.route(mux, "GET /api/v1/admin/audit", s.audit)
	s.route(mux, "PUT /api/v1/admin/instruments/{id}", s.changePolicy)
	r.Handle("/api/v1/*", mux)
	r.Handle("/ws/*", mux)
}

type httpError struct {
	code    int
	message string
}

func (e httpError) Error() string { return e.message }

func problem(code int, message string) error { return httpError{code, message} }

func (s *Service) route(mux *http.ServeMux, pattern string, f func(http.ResponseWriter, *http.Request) error) {
	mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/v1/") {
			defer s.observeAPI(time.Now())
		}
		w.Header().Set("Cache-Control", "no-store")
		// Legacy clients omit the account type and use this virtual wallet.
		for _, scope := range []string{r.Header.Get("X-Trading-Account"), r.URL.Query().Get("accountType")} {
			if scope != "" && scope != "demo" {
				writeJSON(w, http.StatusConflict, map[string]string{"error": "This service supports Demo accounts only."})
				return
			}
		}
		// Browser mutations require JSON, which also forces a preflight on cross-origin requests.
		if r.Method == http.MethodPost || r.Method == http.MethodPut || r.Method == http.MethodDelete {
			if r.Header.Get("Content-Type") != "application/json" {
				writeJSON(w, 415, map[string]string{"error": "Send application/json."})
				return
			}
		}
		if err := f(w, r); err != nil {
			var response httpError
			if !errors.As(err, &response) {
				log.Printf("%s: %T", pattern, err)
				response = httpError{500, "The simulator could not complete the request."}
			}
			writeJSON(w, response.code, map[string]string{"error": response.message})
		}
	})
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(value); err != nil {
		log.Printf("write JSON: %v", err)
	}
}

func readJSON(w http.ResponseWriter, r *http.Request, value any) error {
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(value); err != nil {
		return problem(400, "Invalid request.")
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		return problem(400, "Invalid request.")
	}
	return nil
}

func (s *Service) SessionsCleanup(ctx context.Context) {
	ticker := time.NewTicker(time.Hour)
	defer ticker.Stop()
	for {
		if _, err := s.db.Exec(ctx, "DELETE FROM simulator.sessions WHERE expires_at <= now()"); err != nil && ctx.Err() == nil {
			log.Printf("session cleanup: %T", err)
		}
		if _, err := s.db.Exec(ctx, "DELETE FROM simulator.admin_login_limits WHERE expires_at <= now()"); err != nil && ctx.Err() == nil {
			log.Printf("admin sign-in limit cleanup: %T", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
