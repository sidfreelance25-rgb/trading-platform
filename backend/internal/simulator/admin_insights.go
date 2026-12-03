package simulator

import (
	"net/http"
	"time"
)

type dailyStat struct {
	Day    string `json:"day"`
	Trades int64  `json:"trades"`
	Volume int64  `json:"volume"`
	Result int64  `json:"result"`
}

type marketStat struct {
	Instrument string `json:"instrument"`
	Name       string `json:"name"`
	Trades     int64  `json:"trades"`
	Volume     int64  `json:"volume"`
	Result     int64  `json:"result"`
}

func (s *Service) marketName(id string) string {
	if i, ok := s.findInstrument(id); ok {
		return i.Name
	}
	return id
}

func (s *Service) overview(w http.ResponseWriter, r *http.Request) error {
	if _, err := s.admin(r); err != nil {
		return err
	}
	ctx := r.Context()
	now := s.now()
	var out struct {
		Customers        int64        `json:"customers"`
		Suspended        int64        `json:"suspended"`
		OpenTrades       int64        `json:"openTrades"`
		OverdueTrades    int64        `json:"overdueTrades"`
		ActiveSockets    int64        `json:"activeSockets"`
		SocketCapacity   int64        `json:"socketCapacity"`
		Liability        int64        `json:"liability"`
		OpenStake        int64        `json:"openStake"`
		NewRegistered    int64        `json:"newRegistered24h"`
		NewGuests        int64        `json:"newGuests24h"`
		ActiveTraders    int64        `json:"activeTraders24h"`
		Trades24h        int64        `json:"trades24h"`
		Volume24h        int64        `json:"volume24h"`
		Result24h        int64        `json:"result24h"`
		Wins24h          int64        `json:"wins24h"`
		Settled24h       int64        `json:"settled24h"`
		Daily            []dailyStat  `json:"daily"`
		Markets          []marketStat `json:"markets"`
		ServerTime       time.Time    `json:"serverTime"`
		CalibrationStart int64        `json:"calibrationStart"`
	}
	err := s.db.QueryRow(ctx, `SELECT
		(SELECT count(*) FROM simulator.accounts WHERE role='user'),
		(SELECT count(*) FROM simulator.accounts WHERE role='user' AND suspended AND deleted_at IS NULL),
		(SELECT count(*) FROM simulator.predictions WHERE outcome='OPEN'),
		(SELECT count(*) FROM simulator.predictions WHERE outcome='OPEN' AND expires_at < now()-interval '2 seconds'),
		(SELECT COALESCE(sum(balance),0) FROM simulator.accounts WHERE role='user' AND deleted_at IS NULL),
		(SELECT COALESCE(sum(stake),0) FROM simulator.predictions WHERE outcome='OPEN')`).
		Scan(&out.Customers, &out.Suspended, &out.OpenTrades, &out.OverdueTrades, &out.Liability, &out.OpenStake)
	if err != nil {
		return err
	}
	err = s.db.QueryRow(ctx, `SELECT
		count(*) FILTER (WHERE a.email NOT LIKE '%@guest.invalid'),
		count(*) FILTER (WHERE a.email LIKE '%@guest.invalid')
		FROM simulator.ledger l JOIN simulator.accounts a ON a.id=l.account_id
		WHERE l.kind='OPENING' AND a.role='user' AND l.created_at > now()-interval '24 hours'`).
		Scan(&out.NewRegistered, &out.NewGuests)
	if err != nil {
		return err
	}
	err = s.db.QueryRow(ctx, `SELECT count(*),COALESCE(sum(stake),0),count(DISTINCT account_id),
		COALESCE(sum(stake-credit) FILTER (WHERE outcome<>'OPEN'),0),
		count(*) FILTER (WHERE outcome='WIN'),count(*) FILTER (WHERE outcome IN ('WIN','LOSS'))
		FROM simulator.predictions WHERE entry_second >= $1`, now.Unix()-86400).
		Scan(&out.Trades24h, &out.Volume24h, &out.ActiveTraders, &out.Result24h, &out.Wins24h, &out.Settled24h)
	if err != nil {
		return err
	}

	today := now.UTC().Truncate(24 * time.Hour)
	first := today.AddDate(0, 0, -6)
	rows, err := s.db.Query(ctx, `SELECT to_char(to_timestamp(entry_second) AT TIME ZONE 'UTC','YYYY-MM-DD'),
		count(*),COALESCE(sum(stake),0),COALESCE(sum(stake-credit) FILTER (WHERE outcome<>'OPEN'),0)
		FROM simulator.predictions WHERE entry_second >= $1 GROUP BY 1`, first.Unix())
	if err != nil {
		return err
	}
	byDay := map[string]dailyStat{}
	for rows.Next() {
		var d dailyStat
		if err := rows.Scan(&d.Day, &d.Trades, &d.Volume, &d.Result); err != nil {
			rows.Close()
			return err
		}
		byDay[d.Day] = d
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	out.Daily = make([]dailyStat, 0, 7)
	for i := 0; i < 7; i++ {
		day := first.AddDate(0, 0, i).Format("2006-01-02")
		d, ok := byDay[day]
		if !ok {
			d = dailyStat{Day: day}
		}
		out.Daily = append(out.Daily, d)
	}

	rows, err = s.db.Query(ctx, `SELECT instrument,count(*),sum(stake),
		COALESCE(sum(stake-credit) FILTER (WHERE outcome<>'OPEN'),0)
		FROM simulator.predictions WHERE entry_second >= $1 GROUP BY instrument ORDER BY sum(stake) DESC,instrument LIMIT 6`, first.Unix())
	if err != nil {
		return err
	}
	out.Markets = []marketStat{}
	for rows.Next() {
		var m marketStat
		if err := rows.Scan(&m.Instrument, &m.Trades, &m.Volume, &m.Result); err != nil {
			rows.Close()
			return err
		}
		m.Name = s.marketName(m.Instrument)
		out.Markets = append(out.Markets, m)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	out.ActiveSockets = int64(len(s.wsSlots))
	out.SocketCapacity = int64(cap(s.wsSlots))
	out.ServerTime = now.UTC()
	out.CalibrationStart = s.calibrationStart
	writeJSON(w, 200, out)
	return nil
}

type exposureRow struct {
	Instrument string `json:"instrument"`
	Name       string `json:"name"`
	Open       int64  `json:"open"`
	UpCount    int64  `json:"upCount"`
	DownCount  int64  `json:"downCount"`
	UpStake    int64  `json:"upStake"`
	DownStake  int64  `json:"downStake"`
	UpProfit   int64  `json:"upProfit"`
	DownProfit int64  `json:"downProfit"`
}

type openTrade struct {
	ID         int64     `json:"id"`
	Email      string    `json:"email"`
	Instrument string    `json:"instrument"`
	Name       string    `json:"name"`
	Direction  string    `json:"direction"`
	Stake      int64     `json:"stake"`
	Duration   int       `json:"duration"`
	ExpiresAt  time.Time `json:"expiresAt"`
}

type leader struct {
	AccountID int64  `json:"accountId"`
	Email     string `json:"email"`
	Trades    int64  `json:"trades"`
	Volume    int64  `json:"volume"`
	Net       int64  `json:"net"`
}

func (s *Service) exposure(w http.ResponseWriter, r *http.Request) error {
	if _, err := s.admin(r); err != nil {
		return err
	}
	ctx := r.Context()
	out := struct {
		Markets []exposureRow `json:"markets"`
		Largest []openTrade   `json:"largest"`
		Leaders []leader      `json:"leaders"`
	}{Markets: []exposureRow{}, Largest: []openTrade{}, Leaders: []leader{}}

	rows, err := s.db.Query(ctx, `SELECT instrument,count(*),
		count(*) FILTER (WHERE direction='UP'),count(*) FILTER (WHERE direction='DOWN'),
		COALESCE(sum(stake) FILTER (WHERE direction='UP'),0),COALESCE(sum(stake) FILTER (WHERE direction='DOWN'),0),
		COALESCE(sum(stake*payout_bps/10000) FILTER (WHERE direction='UP'),0),
		COALESCE(sum(stake*payout_bps/10000) FILTER (WHERE direction='DOWN'),0)
		FROM simulator.predictions WHERE outcome='OPEN' GROUP BY instrument ORDER BY sum(stake) DESC,instrument`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var e exposureRow
		if err := rows.Scan(&e.Instrument, &e.Open, &e.UpCount, &e.DownCount, &e.UpStake, &e.DownStake, &e.UpProfit, &e.DownProfit); err != nil {
			rows.Close()
			return err
		}
		e.Name = s.marketName(e.Instrument)
		out.Markets = append(out.Markets, e)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	rows, err = s.db.Query(ctx, `SELECT p.id,a.email,p.instrument,p.direction,p.stake,p.duration,p.expires_at
		FROM simulator.predictions p JOIN simulator.accounts a ON a.id=p.account_id
		WHERE p.outcome='OPEN' ORDER BY p.stake DESC,p.id LIMIT 10`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var t openTrade
		if err := rows.Scan(&t.ID, &t.Email, &t.Instrument, &t.Direction, &t.Stake, &t.Duration, &t.ExpiresAt); err != nil {
			rows.Close()
			return err
		}
		t.Name = s.marketName(t.Instrument)
		out.Largest = append(out.Largest, t)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	rows, err = s.db.Query(ctx, `SELECT a.id,a.email,count(*),sum(p.stake),sum(p.credit-p.stake)
		FROM simulator.predictions p JOIN simulator.accounts a ON a.id=p.account_id
		WHERE p.outcome<>'OPEN' AND p.entry_second >= $1 AND a.deleted_at IS NULL
		GROUP BY a.id,a.email HAVING sum(p.credit-p.stake) > 0 ORDER BY sum(p.credit-p.stake) DESC,a.id LIMIT 10`, s.now().Unix()-7*86400)
	if err != nil {
		return err
	}
	for rows.Next() {
		var l leader
		if err := rows.Scan(&l.AccountID, &l.Email, &l.Trades, &l.Volume, &l.Net); err != nil {
			rows.Close()
			return err
		}
		out.Leaders = append(out.Leaders, l)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	writeJSON(w, 200, out)
	return nil
}
