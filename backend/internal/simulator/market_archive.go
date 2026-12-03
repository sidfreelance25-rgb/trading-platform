package simulator

import (
	"context"
	"log"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
)

// Each cached minute holds the same deterministic second-by-second path used by settlement.
// Only elapsed seconds are exposed by the history and streaming endpoints.
const cacheMinutes = 9

type tickMinute struct {
	start  int64
	prices [60]int64
	fine   [600]float64
}
type marketCache struct {
	sync.RWMutex
	pairs map[string]*[cacheMinutes]tickMinute
}

func makeMinute(i instrument, start int64) tickMinute {
	m := tickMinute{start: start}
	for n := range m.prices {
		path := i.secondPath(start + int64(n))
		copy(m.fine[n*10:], path[:])
		m.prices[n] = int64(path[0])
	}
	return m
}

func (s *Service) RunMarketFeed(ctx context.Context) {
	var cached int64 = -1
	var next int64
	initialized := false
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for ctx.Err() == nil {
		now := s.now().Unix()
		minute := now - now%60
		if minute != cached {
			s.marketCache.Lock()
			if s.marketCache.pairs == nil {
				s.marketCache.pairs = make(map[string]*[cacheMinutes]tickMinute)
			}
			for _, i := range instruments {
				if !i.isOTC() {
					continue
				}
				ring := s.marketCache.pairs[i.ID]
				if ring == nil {
					ring = new([cacheMinutes]tickMinute)
					s.marketCache.pairs[i.ID] = ring
				}
				first := minute
				if cached < 0 {
					first = minute - (cacheMinutes-1)*60
				}
				for start := first; start <= minute; start += 60 {
					ring[(start/60)%cacheMinutes] = makeMinute(s.calibrated(i), start)
				}
			}
			s.marketCache.Unlock()
			cached = minute
		}
		var err error
		if !initialized {
			// Bootstrap enough history for the largest initial chart (120 five-minute candles).
			err = s.db.QueryRow(ctx, "SELECT COALESCE(max(minute)+60,$1::bigint) FROM simulator.otc_fast_minutes", minute-600*60).Scan(&next)
			initialized = err == nil
		}
		if err == nil && next < minute {
			end := min(minute, next+20*60)
			batch := new(pgx.Batch)
			for start := next; start < end; start += 60 {
				for _, i := range instruments {
					if !i.isOTC() {
						continue
					}
					block := makeMinute(s.calibrated(i), start)
					batch.Queue("INSERT INTO simulator.otc_fast_minutes(instrument,minute,prices,fine) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING", i.ID, start, block.prices[:], block.fine[:])
				}
			}
			// pgx runs the batch in one implicit transaction; advance only after commit.
			err = s.db.SendBatch(ctx, batch).Close()
			if err == nil {
				next = end
				continue
			}
		}
		if err != nil && ctx.Err() == nil {
			log.Printf("OTC archive: %v", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (s *Service) marketMinutes(ctx context.Context, i instrument, first, last int64) (map[int64]tickMinute, error) {
	blocks := make(map[int64]tickMinute)
	if !i.isOTC() {
		return blocks, nil
	}
	s.marketCache.RLock()
	if ring := s.marketCache.pairs[i.ID]; ring != nil {
		for _, m := range ring {
			if m.start > 0 && m.start >= first && m.start <= last {
				blocks[m.start] = m
			}
		}
	}
	s.marketCache.RUnlock()
	for last >= first {
		if _, ok := blocks[last]; !ok {
			break
		}
		last -= 60
	}
	if last < first || s.db == nil {
		return blocks, nil
	}
	rows, err := s.db.Query(ctx, "SELECT minute,prices,fine FROM simulator.otc_fast_minutes WHERE instrument=$1 AND minute BETWEEN $2 AND $3", i.ID, first, last)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var m tickMinute
		if err := rows.Scan(&m.start, &m.prices, &m.fine); err != nil {
			return nil, err
		}
		blocks[m.start] = m
	}
	return blocks, rows.Err()
}
