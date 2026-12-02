package simulator

import (
	"context"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"math"
	"net/http"
	"net/http/httptest"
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
