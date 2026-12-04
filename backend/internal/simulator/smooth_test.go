package simulator

import (
	"context"
	"encoding/json"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"math"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestSmoothSocketCadence(t *testing.T) {
	s := Service{now: time.Now, wsSlots: make(chan struct{}, 2)}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.SetPathValue("id", "USDINR-OTC")
		if err := s.marketSocket(w, r); err != nil {
			t.Error(err)
		}
	}))
	defer server.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	c, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(server.URL, "http")+"?rate=5", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer c.CloseNow()
	var prev time.Time
	var seq int64
	var worst, sum float64
	for j := 0; j < 32; j++ {
		var m struct {
			Sequence, ServerTime int64
			Price                float64
			Candle               smoothBar
		}
		if err = wsjson.Read(ctx, c, &m); err != nil {
			t.Fatal(err)
		}
		now := time.Now()
		if m.Price != m.Candle.Close || m.ServerTime != 200*m.Sequence || j > 0 && m.Sequence != seq+1 {
			t.Fatal("inconsistent tick", m)
		}
		if j >= 2 {
			ms := float64(now.Sub(prev)) / float64(time.Millisecond)
			sum += ms
			worst = max(worst, math.Abs(ms-200))
		}
		prev = now
		seq = m.Sequence
	}
	t.Logf("30 intervals: mean %.2f ms, maximum jitter %.2f ms", sum/30, worst)
	if worst >= 10 {
		t.Fatalf("jitter %.2f ms", worst)
	}
}

func TestLongCandleIntervalsStayCheapAndConsistent(t *testing.T) {
	s := Service{now: time.Now, wsSlots: make(chan struct{}, 2)}
	for _, interval := range []string{"10", "120", "180", "600", "900", "1800", "3600", "14400", "86400"} {
		request := httptest.NewRequest("GET", "/?rate=5&interval="+interval, nil)
		request.SetPathValue("id", "USDINR-OTC")
		recorder := httptest.NewRecorder()
		started := time.Now()
		if err := s.marketHistory(recorder, request); err != nil {
			t.Fatalf("interval %s: %v", interval, err)
		}
		if elapsed := time.Since(started); elapsed > time.Second {
			t.Fatalf("interval %s took %s", interval, elapsed)
		}
		var history struct {
			Candles []smoothBar `json:"candles"`
		}
		if err := json.NewDecoder(recorder.Body).Decode(&history); err != nil || len(history.Candles) != 120 {
			t.Fatalf("interval %s returned %d candles (%v)", interval, len(history.Candles), err)
		}
		size, _ := strconv.ParseInt(interval, 10, 64)
		for n, bar := range history.Candles {
			if bar.Time%size != 0 || bar.High < max(bar.Open, bar.Close) || bar.Low > min(bar.Open, bar.Close) ||
				n > 0 && bar.Time != history.Candles[n-1].Time+size {
				t.Fatalf("interval %s candle %d is malformed: %+v", interval, n, bar)
			}
		}
	}
	request := httptest.NewRequest("GET", "/?interval=86400", nil)
	request.SetPathValue("id", "USDINR-OTC")
	if err := s.marketHistory(httptest.NewRecorder(), request); err == nil {
		t.Fatal("legacy per-second history must reject daily candles")
	}
}

func TestQuietStreamMatchesHistory(t *testing.T) {
	now := time.Unix(1780000022, 500_000_000)
	s := Service{now: func() time.Time { return now }, wsSlots: make(chan struct{}, 2)}
	request := httptest.NewRequest("GET", "/?rate=2&interval=60", nil)
	request.SetPathValue("id", "EURUSD-OTC")
	h := httptest.NewRecorder()
	if err := s.marketHistory(h, request); err != nil {
		t.Fatal(err)
	}
	var history struct {
		Sequence int64
		Candles  []smoothBar
	}
	if err := json.NewDecoder(h.Body).Decode(&history); err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.SetPathValue("id", "EURUSD-OTC")
		if err := s.marketSocket(w, r); err != nil {
			t.Error(err)
		}
	}))
	defer server.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	c, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(server.URL, "http")+"?rate=2&interval=60", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer c.CloseNow()
	i, _ := s.findInstrument("EURUSD-OTC")
	for n := int64(0); n < 2; n++ {
		var tick struct {
			Sequence, ServerTime int64
			Price                float64
			Candle               smoothBar
		}
		if err := wsjson.Read(ctx, c, &tick); err != nil {
			t.Fatal(err)
		}
		if tick.ServerTime != now.UnixMilli()+500*n || tick.Sequence != history.Sequence+n {
			t.Fatal("incorrect cadence", tick)
		}
		if n == 0 {
			path := i.secondPath(now.Unix())
			if tick.Candle != history.Candles[len(history.Candles)-1] || tick.Price != (path[0]+path[5])/2 {
				t.Fatal("half-second quote or OHLC mismatch", tick)
			}
		} else if tick.Price != float64(i.price(now.Unix()+1)) {
			t.Fatal("settlement mark mismatch", tick)
		}
	}
}
