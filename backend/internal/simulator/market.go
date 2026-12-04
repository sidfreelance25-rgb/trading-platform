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
	ID               string
	Name             string
	Category         string
	Base             int64
	Swing            int64
	PriceStep        int64
	ModelVersion     string
	reference        int64
	calibrationStart int64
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
	{ID: "AUDCAD-OTC", Name: "AUD / CAD", Base: 89_730, Swing: 897, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "AUDCHF-OTC", Name: "AUD / CHF", Base: 58_270, Swing: 583, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "AUDJPY-OTC", Name: "AUD / JPY", Base: 9_970_000, Swing: 99_700, PriceStep: 100, ModelVersion: otcModelVersion},
	{ID: "AUDNZD-OTC", Name: "AUD / NZD", Base: 107_570, Swing: 1_076, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "CADCHF-OTC", Name: "CAD / CHF", Base: 64_940, Swing: 649, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "CADJPY-OTC", Name: "CAD / JPY", Base: 11_112_000, Swing: 111_120, PriceStep: 100, ModelVersion: otcModelVersion},
	{ID: "CHFJPY-OTC", Name: "CHF / JPY", Base: 17_110_000, Swing: 171_100, PriceStep: 100, ModelVersion: otcModelVersion},
	{ID: "EURAUD-OTC", Name: "EUR / AUD", Base: 166_130, Swing: 1_661, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "EURCAD-OTC", Name: "EUR / CAD", Base: 149_060, Swing: 1_491, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "EURCHF-OTC", Name: "EUR / CHF", Base: 96_810, Swing: 968, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "EURNZD-OTC", Name: "EUR / NZD", Base: 178_700, Swing: 1_787, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "GBPAUD-OTC", Name: "GBP / AUD", Base: 193_350, Swing: 1_934, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "GBPCAD-OTC", Name: "GBP / CAD", Base: 173_490, Swing: 1_735, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "GBPCHF-OTC", Name: "GBP / CHF", Base: 112_670, Swing: 1_127, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "GBPJPY-OTC", Name: "GBP / JPY", Base: 19_277_000, Swing: 192_770, PriceStep: 100, ModelVersion: otcModelVersion},
	{ID: "GBPNZD-OTC", Name: "GBP / NZD", Base: 207_980, Swing: 2_080, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "NZDCAD-OTC", Name: "NZD / CAD", Base: 83_420, Swing: 834, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "NZDCHF-OTC", Name: "NZD / CHF", Base: 54_170, Swing: 542, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "NZDJPY-OTC", Name: "NZD / JPY", Base: 9_269_000, Swing: 92_690, PriceStep: 100, ModelVersion: otcModelVersion},
	{ID: "USDARS-OTC", Name: "USD / ARS", Base: 118_000_000, Swing: 1_180_000, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "USDBDT-OTC", Name: "USD / BDT", Base: 12_150_000, Swing: 121_500, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "USDBRL-OTC", Name: "USD / BRL", Base: 568_000, Swing: 5_680, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "USDCOP-OTC", Name: "USD / COP", Base: 421_000_000, Swing: 4_210_000, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "USDDZD-OTC", Name: "USD / DZD", Base: 13_430_000, Swing: 134_300, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "USDEGP-OTC", Name: "USD / EGP", Base: 5_060_000, Swing: 50_600, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "USDIDR-OTC", Name: "USD / IDR", Base: 1_625_000_000, Swing: 16_250_000, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "USDINR-OTC", Name: "USD / INR", Base: 8_430_000, Swing: 84_300, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "USDMXN-OTC", Name: "USD / MXN", Base: 1_970_000, Swing: 19_700, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "USDNGN-OTC", Name: "USD / NGN", Base: 153_500_000, Swing: 1_535_000, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "USDPHP-OTC", Name: "USD / PHP", Base: 5_780_000, Swing: 57_800, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "USDPKR-OTC", Name: "USD / PKR", Base: 27_940_000, Swing: 279_400, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "USDZAR-OTC", Name: "USD / ZAR", Base: 1_840_000, Swing: 18_400, PriceStep: 1, ModelVersion: otcModelVersion},
	{ID: "EURUSD", Name: "EUR / USD", Base: 108650, Swing: 1100},
	{ID: "GBPUSD", Name: "GBP / USD", Base: 126450, Swing: 1400},
	{ID: "USDJPY", Name: "USD / JPY", Base: 15245000, Swing: 55000},
}

// OTCInstrumentIDs lists the symbols that require a trading policy at startup.
func OTCInstrumentIDs() []string {
	var ids []string
	for _, item := range instruments {
		if item.isOTC() {
			ids = append(ids, item.ID)
		}
	}
	return ids
}

func findInstrument(id string) (instrument, bool) {
	for _, item := range instruments {
		if item.ID == id {
			return item, true
		}
	}
	return instrument{}, false
}

func (s *Service) calibrated(i instrument) instrument {
	if s.calibrationStart != 0 {
		i.reference = otcReference[i.ID]
		i.calibrationStart = s.calibrationStart
	}
	return i
}

func (s *Service) findInstrument(id string) (instrument, bool) {
	i, ok := findInstrument(id)
	return s.calibrated(i), ok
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
	case "1", "5", "10", "15", "30", "60", "120", "180", "300", "600", "900", "1800", "3600", "14400", "86400":
		interval, _ := strconv.ParseInt(value, 10, 64)
		if interval > 300 && streamRate(r) == 0 {
			return 0, problem(400, "Candle intervals above five minutes need the smooth stream.")
		}
		return interval, nil
	default:
		return 0, problem(400, "Unsupported candle interval.")
	}
}

func (s *Service) marketHistory(w http.ResponseWriter, r *http.Request) error {
	i, ok := s.findInstrument(r.PathValue("id"))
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
	if rate := streamRate(r); rate != 0 {
		return s.smoothHistory(w, r, i, interval, end, rate)
	}
	cutoff := end
	items := make([]candle, 120)
	first := end - end%interval - int64(len(items)-1)*interval
	blocks, err := s.marketMinutes(r.Context(), i, first-first%60, end-end%60)
	if err != nil {
		return err
	}
	priceAt := func(second int64) int64 {
		if block, ok := blocks[second-second%60]; ok {
			return block.prices[second%60]
		}
		return i.price(second)
	}
	for idx := len(items) - 1; idx >= 0; idx-- {
		start := end - end%interval
		open := priceAt(start)
		items[idx] = candle{start, open, open, open, open}
		for second := start + 1; second <= end; second++ {
			items[idx].addTick(priceAt(second))
		}
		end = items[idx].Time - 1
	}
	writeJSON(w, 200, struct {
		Candles  []candle `json:"candles"`
		Sequence int64    `json:"sequence"`
	}{items, cutoff})
	return nil
}

func (s *Service) marketSocket(w http.ResponseWriter, r *http.Request) error {
	i, ok := s.findInstrument(r.PathValue("id"))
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
	if rate := streamRate(r); rate != 0 {
		return s.smoothSocket(ctx, conn, i, interval, resumeSequence(r), rate)
	}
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
				price := int64(0)
				s.marketCache.RLock()
				if ring := s.marketCache.pairs[i.ID]; ring != nil {
					block := &ring[(second/60)%cacheMinutes]
					if block.start == second-second%60 {
						price = block.prices[second%60]
					}
				}
				s.marketCache.RUnlock()
				if price == 0 {
					price = i.price(second)
				}
				current.addTick(price)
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
