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
