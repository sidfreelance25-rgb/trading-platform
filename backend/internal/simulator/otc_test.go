package simulator

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
)

func TestPriceModelFixtures(t *testing.T) {
	seconds := [...]int64{1796023754, 1780000000, 1780000015}
	for _, market := range []struct {
		id     string
		prices [len(seconds)]int64
	}{
		{"EURUSD-OTC", [3]int64{108810, 108771, 108756}},
		{"GBPUSD-OTC", [3]int64{126009, 126257, 126323}},
		{"USDJPY-OTC", [3]int64{15249700, 15239000, 15243400}},
		{"EURUSD", [3]int64{108775, 108100, 108885}},
		{"GBPUSD", [3]int64{126595, 126321, 125563}},
		{"USDJPY", [3]int64{15291446, 15217404, 15215173}},
	} {
		t.Run(market.id, func(t *testing.T) {
			i, ok := findInstrument(market.id)
			if !ok {
				t.Fatal("missing instrument")
			}
			for n, second := range seconds {
				if got := i.price(second); got != market.prices[n] {
					t.Errorf("price at %d = %d, want %d", second, got, market.prices[n])
				}
			}
		})
	}
}

func TestOTCBoundsAndPricePrecision(t *testing.T) {
	const start = 1780000000
	for _, i := range instruments {
		if !i.isOTC() {
			continue
		}
		t.Run(i.ID, func(t *testing.T) {
			for second := int64(start); second < start+24*60*60; second++ {
				price := i.price(second)
				if price < i.Base-i.Swing || price > i.Base+i.Swing || price%i.PriceStep != 0 {
					t.Fatalf("price %d at %d is outside the configured range or precision", price, second)
				}
			}
		})
	}
}

func TestLiveOTCCandleMatchesHistoryAcrossRolloverAndGap(t *testing.T) {
	const boundary = int64(1780000200)
	i, _ := findInstrument("EURUSD-OTC")
	s := New(nil, false)
	var clock atomic.Int64
	s.now = func() time.Time { return time.Unix(clock.Load(), 123_000_000) }

	mux := http.NewServeMux()
	s.route(mux, "GET /ws/market/{id}", s.marketSocket)
	s.route(mux, "GET /api/v1/instruments/{id}/candles", s.marketHistory)
	server := httptest.NewServer(mux)
	defer server.Close()

	clock.Store(boundary - 2)
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	url := "ws" + strings.TrimPrefix(server.URL, "http") + "/ws/market/" + i.ID + "?interval=300"
	conn, _, err := websocket.Dial(ctx, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()

	var update struct {
		Sequence   int64  `json:"sequence"`
		Price      int64  `json:"price"`
		ServerTime int64  `json:"serverTime"`
		Candle     candle `json:"candle"`
	}
	for _, second := range []int64{boundary - 2, boundary - 1, boundary, boundary + 180} {
		clock.Store(second)
		if err := wsjson.Read(ctx, conn, &update); err != nil {
			t.Fatal(err)
		}
		want := i.candle(second, 300)
		if update.Sequence != second || update.ServerTime != second*1000+123 ||
			update.Price != i.price(second) || update.Candle != want {
			t.Fatalf("unexpected live update at %d: %+v, want candle %+v", second, update, want)
		}
	}

	response, err := server.Client().Get(server.URL + "/api/v1/instruments/" + i.ID + "/candles?interval=300")
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	var history struct {
		Sequence int64    `json:"sequence"`
		Candles  []candle `json:"candles"`
	}
	if err := json.NewDecoder(response.Body).Decode(&history); err != nil {
		t.Fatal(err)
	}
	if response.StatusCode != http.StatusOK || len(history.Candles) != 120 ||
		history.Sequence != update.Sequence || history.Candles[len(history.Candles)-1] != update.Candle {
		t.Fatalf("history status %d and sequence %d disagree with the live candle at %d", response.StatusCode, history.Sequence, update.Sequence)
	}
}

func TestCalibratedRangesAndArchiveContinuity(t *testing.T) {
	const start = int64(1796256000)
	s := &Service{calibrationStart: start}
	if len(otcReference) != len(OTCInstrumentIDs()) {
		t.Fatal("reference snapshot must cover every OTC pair")
	}
	for _, old := range instruments {
		if !old.isOTC() {
			continue
		}
		t.Run(old.ID, func(t *testing.T) {
			i := s.calibrated(old)
			if i.reference <= 0 {
				t.Fatal("missing reference")
			}
			if got, want := makeMinute(i, start-60), makeMinute(old, start-60); got != want {
				t.Fatal("calibration changed historical prices")
			}
			if i.price(start) != old.price(start) {
				t.Fatal("price jumped at the cutover")
			}
			base, swing := i.otcRange(start + otcTransitionSeconds/2)
			if base != old.Base+(i.reference-old.Base)/2 || swing <= 0 {
				t.Fatalf("unexpected midpoint range: %d ± %d", base, swing)
			}
			second := start + otcTransitionSeconds
			base, swing = i.otcRange(second)
			if base != i.reference || swing != base/100 {
				t.Fatalf("unexpected final range: %d ± %d", base, swing)
			}
			for sec := second; sec < second+3600; sec++ {
				p := i.price(sec)
				if p%i.PriceStep != 0 || p < base-swing || p > base+swing {
					t.Fatalf("settlement quote %d is outside the configured range or tick size", p)
				}
				path := i.secondPath(sec)
				if path[0] != float64(p) {
					t.Fatal("live tick and settlement quote differ at the same second")
				}
				for _, tick := range path {
					if tick != float64(int64(tick)) || int64(tick)%i.PriceStep != 0 {
						t.Fatalf("live quote %f is off tick", tick)
					}
				}
			}
		})
	}
}
