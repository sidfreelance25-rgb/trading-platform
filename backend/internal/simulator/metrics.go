package simulator

import (
	"fmt"
	"net/http"
	"sync/atomic"
	"time"
)

type metrics struct {
	requests              atomic.Uint64
	accepted              atomic.Uint64
	settled               atomic.Uint64
	settlementErrors      atomic.Uint64
	apiDurationMicros     atomic.Uint64
	apiResponses          atomic.Uint64
	settlementDelayMicros atomic.Uint64
}

func (s *Service) Measure(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.metrics.requests.Add(1)
		next.ServeHTTP(w, r)
	})
}

func (s *Service) Metrics(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
	fmt.Fprintf(w, `# TYPE simulator_http_requests_total counter
simulator_http_requests_total %d
# TYPE simulator_predictions_accepted_total counter
simulator_predictions_accepted_total %d
# TYPE simulator_predictions_settled_total counter
simulator_predictions_settled_total %d
# TYPE simulator_settlement_errors_total counter
simulator_settlement_errors_total %d
# TYPE simulator_api_responses_total counter
simulator_api_responses_total %d
# TYPE simulator_api_response_microseconds_total counter
simulator_api_response_microseconds_total %d
# TYPE simulator_settlement_delay_microseconds_total counter
simulator_settlement_delay_microseconds_total %d
# TYPE simulator_websocket_connections gauge
simulator_websocket_connections %d
# TYPE simulator_db_pool_acquired gauge
simulator_db_pool_acquired %d
`, s.metrics.requests.Load(), s.metrics.accepted.Load(), s.metrics.settled.Load(),
		s.metrics.settlementErrors.Load(), s.metrics.apiResponses.Load(), s.metrics.apiDurationMicros.Load(),
		s.metrics.settlementDelayMicros.Load(), len(s.wsSlots), s.db.Stat().AcquiredConns())
}

func (s *Service) acquireSocket() bool {
	select {
	case s.wsSlots <- struct{}{}:
		return true
	default:
		return false
	}
}

func (s *Service) observeAPI(start time.Time) {
	s.metrics.apiDurationMicros.Add(uint64(time.Since(start).Microseconds()))
	s.metrics.apiResponses.Add(1)
}
