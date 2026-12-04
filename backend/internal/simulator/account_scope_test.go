package simulator

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestSimulatorRejectsRealAccountScope(t *testing.T) {
	s := New(nil, false)
	mux := http.NewServeMux()
	s.route(mux, "POST /orders", func(http.ResponseWriter, *http.Request) error {
		t.Fatal("Real order reached simulator")
		return nil
	})
	for _, path := range []string{"/orders", "/orders?accountType=real"} {
		req := httptest.NewRequest("POST", path, nil)
		req.Header.Set("Content-Type", "application/json")
		if path == "/orders" {
			req.Header.Set("X-Trading-Account", "real")
		}
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, req)
		if response.Code != http.StatusConflict {
			t.Fatalf("%s returned %d", path, response.Code)
		}
	}
}
