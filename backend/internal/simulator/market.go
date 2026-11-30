package simulator

import (
	"context"
	"math"
	"net/http"
	"strconv"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
)

type instrument struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Base  int64  `json:"-"`
	Swing int64  `json:"-"`
}

var instruments = []instrument{
	{"EURUSD", "EUR / USD", 108650, 1100},
	{"GBPUSD", "GBP / USD", 126450, 1400},
	{"USDJPY", "USD / JPY", 15245000, 55000},
}

func findInstrument(id string) (instrument, bool) {
	for _, item := range instruments {
		if item.ID == id {
			return item, true
		}
	}
	return instrument{}, false
}

// Prices are integer units at a scale of 100,000. Every UTC second has one
// reproducible tick per instrument, independent of accounts and predictions.
func (i instrument) price(second int64) int64 {
	seed := uint64(i.Base)
	noise := uint64(second) + seed
	noise = (noise ^ (noise >> 30)) * 0xbf58476d1ce4e5b9
	noise = (noise ^ (noise >> 27)) * 0x94d049bb133111eb
	noise ^= noise >> 31
	t := float64(second) + float64(seed%997)
	offset := .48*math.Sin(t/61) + .29*math.Sin(t/17) + .16*math.Sin(t/5) + .07*(float64(noise%1000)/500-1)
	return i.Base + int64(math.Round(float64(i.Swing)*offset))
}

type candle struct {
	Time  int64 `json:"time"`
	Open  int64 `json:"open"`
	High  int64 `json:"high"`
	Low   int64 `json:"low"`
	Close int64 `json:"close"`
}

func (i instrument) candle(second, interval int64) candle {
	start := second - second%interval
	open := i.price(start)
	result := candle{start, open, open, open, open}
	for tick := start + 1; tick <= second; tick++ {
		result.Close = i.price(tick)
		result.High = max(result.High, result.Close)
		result.Low = min(result.Low, result.Close)
	}
	return result
}

func marketInterval(r *http.Request) (int64, error) {
	value := r.URL.Query().Get("interval")
	if value == "" {
		return 5, nil
	}
	switch value {
	case "1", "5", "15", "30", "60", "300":
		interval, _ := strconv.ParseInt(value, 10, 64)
		return interval, nil
	default:
		return 0, problem(400, "Unsupported candle interval.")
	}
}

func (s *Service) marketHistory(w http.ResponseWriter, r *http.Request) error {
	i, ok := findInstrument(r.PathValue("id"))
	if !ok {
		return problem(404, "Unknown instrument.")
	}
	interval, err := marketInterval(r)
	if err != nil {
		return err
	}
	end := s.now().Unix()
	if value := r.URL.Query().Get("before"); value != "" {
		before, err := strconv.ParseInt(value, 10, 64)
		if err != nil || before < 120*interval || before%interval != 0 || before > end {
			return problem(400, "Invalid candle cursor.")
		}
		end = before - 1
	}
	cutoff := end
	items := make([]candle, 120)
	for idx := len(items) - 1; idx >= 0; idx-- {
		items[idx] = i.candle(end, interval)
		end = items[idx].Time - 1
	}
	writeJSON(w, 200, struct {
		Candles  []candle `json:"candles"`
		Sequence int64    `json:"sequence"`
	}{items, cutoff})
	return nil
}

func (s *Service) marketSocket(w http.ResponseWriter, r *http.Request) error {
	i, ok := findInstrument(r.PathValue("id"))
	if !ok {
		return problem(404, "Unknown instrument.")
	}
	interval, err := marketInterval(r)
	if err != nil {
		return err
	}
	if !s.acquireSocket() {
		return problem(503, "Live connection capacity reached. Try again shortly.")
	}
	defer func() { <-s.wsSlots }()
	conn, err := websocket.Accept(w, r, nil)
	if err != nil {
		return nil
	}
	defer conn.CloseNow()
	ctx := conn.CloseRead(r.Context())
	ticker := time.NewTicker(250 * time.Millisecond)
	defer ticker.Stop()
	var last int64
	for {
		second := s.now().Unix()
		if second != last {
			update := struct {
				Sequence   int64  `json:"sequence"`
				Price      int64  `json:"price"`
				ServerTime int64  `json:"serverTime"`
				Candle     candle `json:"candle"`
			}{second, i.price(second), s.now().UnixMilli(), i.candle(second, interval)}
			writeCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
			err := wsjson.Write(writeCtx, conn, update)
			cancel()
			if err != nil {
				return nil
			}
			last = second
		}
		select {
		case <-ctx.Done():
			return nil
		case <-ticker.C:
		}
	}
}
