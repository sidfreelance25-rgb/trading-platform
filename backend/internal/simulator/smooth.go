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

// Bridge between settlement marks so every whole-second price remains reproducible.
func (i instrument) secondPath(sec int64) [10]float64 {
	var p [10]float64
	start, end := float64(i.price(sec)), float64(i.price(sec+1))
	seed := otcDraw(uint64(i.Base), sec)
	_, swing := i.otcRange(sec)
	sigma := float64(swing) * (.002 + .001*float64(otcPath(uint64(i.Base), sec, 110))/float64(otcScale))
	var noise [11]float64
	for j := 1; j <= 10; j++ {
		seed = mixPriceSeed(seed + 1)
		u := (float64(seed>>12) + .5) / (1 << 52)
		// Inverse CDF of Student's t with two degrees of freedom, bounded in the tails.
		shock := (2*u - 1) / math.Sqrt(2*u*(1-u))
		noise[j] = noise[j-1] + sigma*math.Sqrt(.1)*max(-3., min(3., shock))
	}
	for j := range p {
		f := float64(j) / 10
		p[j] = start + (end-start)*f + noise[j] - f*noise[10]
		if i.reference > 0 && sec >= i.calibrationStart {
			step := float64(i.PriceStep)
			p[j] = math.Round(p[j]/step) * step
		}
	}
	return p
}

type smoothBar struct {
	Time  int64   `json:"time"`
	Open  float64 `json:"open"`
	High  float64 `json:"high"`
	Low   float64 `json:"low"`
	Close float64 `json:"close"`
}

func (b *smoothBar) add(seq, interval int64, p float64) {
	start := seq / 10 / interval * interval
	if b.Time != start {
		*b = smoothBar{start, p, p, p, p}
		return
	}
	b.Close = p
	b.High = max(b.High, p)
	b.Low = min(b.Low, p)
}
func (s *Service) smoothPrice(i instrument, seq int64) float64 {
	sec := seq / 10
	s.marketCache.RLock()
	if ring := s.marketCache.pairs[i.ID]; ring != nil {
		m := &ring[(sec/60)%cacheMinutes]
		if m.start == sec-sec%60 {
			p := m.fine[seq%600]
			s.marketCache.RUnlock()
			return p
		}
	}
	s.marketCache.RUnlock()
	return i.secondPath(sec)[seq%10]
}

// The quieter stream keeps settlement marks and dampens the intervening half-second move.
func (i instrument) halfSecondPrice(open, mid float64, sec int64) float64 {
	price := (open + mid) / 2
	if i.reference > 0 && sec >= i.calibrationStart {
		step := float64(i.PriceStep)
		price = math.Round(price/step) * step
	}
	return price
}

// Long candles sample about 300 seconds each instead of every second, so a daily chart
// costs the same to build as a five-minute one. Every supported interval is a multiple of it.
func sampleStep(interval int64) int64 { return max(1, interval/300) }

func (s *Service) smoothSocket(ctx context.Context, c *websocket.Conn, i instrument, interval, last, rate int64) error {
	origin := s.now()
	clock := time.Now()
	stepMs := 1000 / rate
	stride := 10 / rate
	seq := origin.UnixMilli() / stepMs
	if last > 0 && seq-last <= 5000 && last <= seq {
		seq = last + 1
	}
	priceAt := func(n int64) float64 {
		p := s.smoothPrice(i, n*stride)
		if rate == 2 && n%2 != 0 {
			return i.halfSecondPrice(s.smoothPrice(i, (n-1)*stride), p, n/rate)
		}
		return p
	}
	var bar smoothBar
	for n := seq / (interval * rate) * interval * rate; n < seq; n += sampleStep(interval) * rate {
		bar.add(n*stride, interval, priceAt(n))
		if rate == 2 && n+1 < seq {
			bar.add((n+1)*stride, interval, priceAt(n+1))
		}
	}
	for ctx.Err() == nil {
		deadline := clock.Add(time.Duration(seq*stepMs-origin.UnixMilli()) * time.Millisecond)
		timer := time.NewTimer(time.Until(deadline))
		select {
		case <-ctx.Done():
			timer.Stop()
			return nil
		case <-timer.C:
		}
		p := priceAt(seq)
		bar.add(seq*stride, interval, p)
		msg := struct {
			Sequence   int64     `json:"sequence"`
			ServerTime int64     `json:"serverTime"`
			SentAt     int64     `json:"sentAt"`
			Price      float64   `json:"price"`
			Candle     smoothBar `json:"candle"`
		}{seq, seq * stepMs, s.now().UnixMilli(), p, bar}
		wc, cancel := context.WithTimeout(ctx, 3*time.Second)
		err := wsjson.Write(wc, c, msg)
		cancel()
		if err != nil {
			return nil
		}
		seq++
	}
	return nil
}
func (s *Service) smoothHistory(w http.ResponseWriter, r *http.Request, i instrument, interval, end, rate int64) error {
	stride := 10 / rate
	seq := s.now().UnixMilli() / (1000 / rate)
	if r.URL.Query().Has("before") {
		seq = (end+1)*rate - 1
	}
	first := seq/rate/interval*interval - 119*interval
	last := seq / rate
	step := sampleStep(interval)
	blocks := map[int64]tickMinute{}
	if step == 1 {
		var err error
		if blocks, err = s.marketMinutes(r.Context(), i, first-first%60, last/60*60); err != nil {
			return err
		}
	}
	bars := make([]smoothBar, 120)
	add := func(sec int64) {
		var path [10]float64
		if m, ok := blocks[sec-sec%60]; ok {
			copy(path[:], m.fine[(sec%60)*10:])
		} else {
			path = i.secondPath(sec)
		}
		for j, p := range path {
			n := sec*10 + int64(j)
			if int64(j)%stride == 0 && n <= seq*stride {
				if rate == 2 && j == 5 {
					p = i.halfSecondPrice(path[0], p, sec)
				}
				bars[(sec-first)/interval].add(n, interval, p)
			}
		}
	}
	for sec := first; sec <= last; sec += step {
		add(sec)
	}
	if (last-first)%step != 0 {
		add(last)
	}
	writeJSON(w, 200, map[string]any{"candles": bars, "sequence": seq})
	return nil
}
func resumeSequence(r *http.Request) int64 {
	v, _ := strconv.ParseInt(r.URL.Query().Get("after"), 10, 64)
	return v
}

// Keep the previous stream available for already-open terminals.
func streamRate(r *http.Request) int64 {
	switch r.URL.Query().Get("rate") {
	case "2":
		return 2
	case "5":
		return 5
	case "10":
		return 10
	}
	return 0
}
