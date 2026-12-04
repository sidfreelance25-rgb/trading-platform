package simulator

import (
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
)

// Virtual OTC valuation: replay 32 prior non-overlapping price changes of the
// remaining horizon from the current quote and average their terminal credits.
func demoSaleCredit(p prediction, i instrument, current, second, horizon int64) int64 {
	var total int64
	for n := int64(0); n < 32; n++ {
		end := second - n*horizon
		_, credit := result(p, current+i.price(end)-i.price(end-horizon))
		total += credit
	}
	return (total + 16) / 32
}

type positionQuote struct {
	TradeID   int64     `json:"tradeId"`
	Current   int64     `json:"current"`
	Projected int64     `json:"projected"`
	Status    string    `json:"status"`
	Token     string    `json:"token,omitempty"`
	Credit    int64     `json:"credit"`
	Deadline  time.Time `json:"deadline"`
}

func (s *Service) saleQuotes(w http.ResponseWriter, r *http.Request) error {
	u, err := s.identity(r)
	if err != nil {
		return err
	}
	ctx := r.Context()
	rows, err := s.db.Query(ctx, "SELECT "+predictionFields+" FROM simulator.predictions WHERE account_id=$1 AND outcome='OPEN' AND instrument IN (SELECT instrument FROM simulator.instrument_policies WHERE enabled) ORDER BY id", u.ID)
	if err != nil {
		return err
	}
	trades, err := pgx.CollectRows(rows, pgx.RowToStructByPos[prediction])
	if err != nil {
		return err
	}
	quotes := make([]positionQuote, 0, len(trades))
	for _, p := range trades {
		now := s.now().UTC()
		q := positionQuote{TradeID: p.ID, Status: "Pricing unavailable"}
		i, ok := s.findInstrument(p.Instrument)
		if ok && i.isOTC() {
			q.Current = i.price(now.Unix())
			_, q.Projected = result(p, q.Current)
			// Reserve one second for expiry processing, independently of the original duration.
			cutoff := p.ExpiresAt.Add(-time.Second)
			q.Status = "Early sale closed"
			if cutoff.After(now) {
				deadline := now.Add(3 * time.Second)
				if cutoff.Before(deadline) {
					deadline = cutoff
				}
				credit := demoSaleCredit(p, i, q.Current, now.Unix(), max(1, p.ExpiresAt.Unix()-now.Unix()))
				err = s.db.QueryRow(ctx, `INSERT INTO simulator.sale_quotes AS q (trade_id,quoted_at,deadline,price,credit)
     SELECT id,$2,$3,$4,$5 FROM simulator.predictions WHERE id=$1 AND outcome='OPEN' FOR SHARE
     ON CONFLICT (trade_id) DO UPDATE SET token=gen_random_uuid(),quoted_at=excluded.quoted_at,
     deadline=excluded.deadline,price=excluded.price,credit=excluded.credit
     WHERE q.deadline<=excluded.quoted_at AND EXISTS(SELECT 1 FROM simulator.predictions WHERE id=$1 AND outcome='OPEN')
     RETURNING token::text,credit,deadline`, p.ID, now, deadline, q.Current, credit).Scan(&q.Token, &q.Credit, &q.Deadline)
				if errors.Is(err, pgx.ErrNoRows) {
					err = s.db.QueryRow(ctx, "SELECT token::text,credit,deadline FROM simulator.sale_quotes WHERE trade_id=$1", p.ID).Scan(&q.Token, &q.Credit, &q.Deadline)
				}
				if err != nil && !errors.Is(err, pgx.ErrNoRows) {
					return err
				}
				if q.Token != "" {
					q.Status = "Available"
				}
			}
		}
		quotes = append(quotes, q)
	}
	writeJSON(w, 200, quotes)
	return nil
}
func (s *Service) sellTrade(w http.ResponseWriter, r *http.Request) error {
	u, e := s.identity(r)
	if e != nil {
		return e
	}
	id, e := parseID(r.PathValue("id"))
	if e != nil {
		return e
	}
	var in struct {
		Token string `json:"token"`
	}
	if e = readJSON(w, r, &in); e != nil {
		return e
	}
	ctx := r.Context()
	tx, e := s.db.Begin(ctx)
	if e != nil {
		return e
	}
	defer tx.Rollback(ctx)
	var allowed bool
	if e = tx.QueryRow(ctx, "SELECT role='user' AND workspace='demo' AND NOT suspended AND deleted_at IS NULL FROM simulator.accounts WHERE id=$1 FOR UPDATE", u.ID).Scan(&allowed); e != nil {
		return e
	}
	if !allowed {
		return problem(403, "Customer access required.")
	}
	var outcome, instrumentID string
	var expiry time.Time
	e = tx.QueryRow(ctx, "SELECT outcome,expires_at,instrument FROM simulator.predictions WHERE id=$1 AND account_id=$2 FOR UPDATE", id, u.ID).Scan(&outcome, &expiry, &instrumentID)
	if errors.Is(e, pgx.ErrNoRows) {
		return problem(404, "Trade not found.")
	}
	if e != nil {
		return e
	}
	var credit, price int64
	var deadline time.Time
	e = tx.QueryRow(ctx, "SELECT credit,price,deadline FROM simulator.sale_quotes WHERE trade_id=$1 AND token::text=$2 FOR UPDATE", id, in.Token).Scan(&credit, &price, &deadline)
	if errors.Is(e, pgx.ErrNoRows) {
		return problem(409, "Offer changed. Review the new amount.")
	}
	if e != nil {
		return e
	}
	if outcome == "SOLD" {
		writeJSON(w, 200, map[string]int64{"credit": credit})
		return nil
	}
	var enabled bool
	e = tx.QueryRow(ctx, "SELECT enabled FROM simulator.instrument_policies WHERE instrument=$1 FOR SHARE", instrumentID).Scan(&enabled)
	if e != nil {
		return e
	}
	if !enabled {
		return problem(409, "Early sale unavailable while the market is paused.")
	}
	now := s.now().UTC()
	if outcome != "OPEN" || !now.Before(expiry) || !now.Before(deadline) {
		return problem(409, "Offer expired. Review the current trade.")
	}
	_, e = tx.Exec(ctx, "UPDATE simulator.predictions SET outcome='SOLD',credit=$2,exit=$3,exit_second=$4,settled_at=$5 WHERE id=$1", id, credit, price, now.Unix(), now)
	if e != nil {
		return e
	}
	if e = postLedger(ctx, tx, u.ID, &id, credit, "SOLD"); e != nil {
		return e
	}
	if e = tx.Commit(ctx); e != nil {
		return e
	}
	writeJSON(w, 200, map[string]int64{"credit": credit})
	return nil
}
