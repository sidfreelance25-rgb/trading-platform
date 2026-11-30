package main

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestStatusRoutes(t *testing.T) {
	for _, test := range []struct {
		name          string
		path          string
		dbUnavailable bool
		wantCode      int
		wantBody      string
	}{
		{"liveness ignores database", "/healthz", true, 200, "{\"status\":\"ok\"}\n"},
		{"readiness requires database", "/readyz", true, 503, "{\"status\":\"unavailable\"}\n"},
		{"frontend receives status", "/api/v1/status", false, 200, "{\"status\":\"ready\"}\n"},
	} {
		t.Run(test.name, func(t *testing.T) {
			handler := routes(func(context.Context) error {
				if test.dbUnavailable {
					return errors.New("database unavailable")
				}
				return nil
			})
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, test.path, nil))
			if response.Code != test.wantCode || response.Body.String() != test.wantBody {
				t.Fatalf("got %d %q, want %d %q", response.Code, response.Body.String(), test.wantCode, test.wantBody)
			}
		})
	}
}
