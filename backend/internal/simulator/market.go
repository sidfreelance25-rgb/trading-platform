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
	ID           string
	Name         string
	Base         int64
	Swing        int64
	PriceStep    int64
	ModelVersion string
}

var instruments = []instrument{
	{ID: "EURUSD-OTC", Name: "EUR / USD", Base: 108650, Swing: 1100, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "GBPUSD-OTC", Name: "GBP / USD", Base: 126450, Swing: 1400, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "USDJPY-OTC", Name: "USD / JPY", Base: 15245000, Swing: 55000, PriceStep: 100, ModelVersion: otcModelVersion},
	{ID: "AUDUSD-OTC", Name: "AUD / USD", Base: 65400, Swing: 900, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "USDCAD-OTC", Name: "USD / CAD", Base: 137200, Swing: 1300, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "USDCHF-OTC", Name: "USD / CHF", Base: 89100, Swing: 900, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "NZDUSD-OTC", Name: "NZD / USD", Base: 60800, Swing: 800, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "EURJPY-OTC", Name: "EUR / JPY", Base: 16521000, Swing: 65000, PriceStep: 100, ModelVersion: otcModelVersion},
	{ID: "EURGBP-OTC", Name: "EUR / GBP", Base: 85900, Swing: 800, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "EURUSD", Name: "EUR / USD", Base: 108650, Swing: 1100},
	{ID: "GBPUSD", Name: "GBP / USD", Base: 126450, Swing: 1400},
	{ID: "USDJPY", Name: "USD / JPY", Base: 15245000, Swing: 55000},
}

func findInstrument(id string) (instrument, bool) {
	for _, item := range instruments {
		if item.ID == id {
			return item, true
		}
	}
	return instrument{}, false
}

func (i instrument) isOTC() bool { return i.ModelVersion != "" }

// Prices are integer units at a scale of 100,000. Every UTC second has one
// reproducible tick per instrument, independent of accounts and predictions.
func (i instrument) price(second int64) int64 {
	if i.ModelVersion == otcModelVersion {
		return i.otcPrice(second)
	}
	return i.legacyPrice(second)
}

// The original curve is kept for the legacy symbols and their predictions.
func (i instrument) legacyPrice(second int64) int64 {
	seed := uint64(i.Base)
	noise := mixPriceSeed(uint64(second) + seed)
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

func (c *candle) addTick(price int64) {
	c.Close = price
	c.High = max(c.High, price)
	c.Low = min(c.Low, price)
}

func (i instrument) candle(second, interval int64) candle {
	start := second - second%interval
	open := i.price(start)
	result := candle{start, open, open, open, open}
	for tick := start + 1; tick <= second; tick++ {
		result.addTick(i.price(tick))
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
	var current candle
	sent := false
	for {
		now := s.now()
		second := now.Unix()
		if !sent || second != last {
			if sent && second == last+1 && second%interval != 0 {
				current.addTick(i.price(second))
			} else {
				current = i.candle(second, interval)
			}
			update := struct {
				Sequence   int64  `json:"sequence"`
				Price      int64  `json:"price"`
				ServerTime int64  `json:"serverTime"`
				Candle     candle `json:"candle"`
			}{second, current.Close, now.UnixMilli(), current}
			writeCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
			err := wsjson.Write(writeCtx, conn, update)
			cancel()
			if err != nil {
				return nil
			}
			last = second
			sent = true
		}
		select {
		case <-ctx.Done():
			return nil
		case <-ticker.C:
		}
	}
}
