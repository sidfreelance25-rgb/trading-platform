package simulator

import (
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
)

type policy struct {
	Change24h    float64 `json:"change24h"`
	Instrument   string  `json:"id"`
	Name         string  `json:"name"`
	Category     string  `json:"category"`
	Enabled      bool    `json:"enabled"`
	PayoutBPS    int     `json:"payoutBps"`
	Source       string  `json:"source"`
	ModelVersion string  `json:"modelVersion"`
}

func (i instrument) policy(enabled bool, payoutBPS int, second int64) policy {
	category := i.Category
	if category == "" {
		category = "currencies"
	}
	previous := i.price(second - 86400)
	version := i.ModelVersion
	if i.reference > 0 && second >= i.calibrationStart {
		version = otcCalibratedVersion
	}
	return policy{
		Change24h:  100 * float64(i.price(second)-previous) / float64(previous),
		Instrument: i.ID, Name: i.Name, Category: category, Enabled: enabled, PayoutBPS: payoutBPS,
		Source: otcSource, ModelVersion: version,
	}
}

func (s *Service) listInstruments(w http.ResponseWriter, r *http.Request) error {
	rows, err := s.db.Query(r.Context(), "SELECT instrument,enabled,payout_bps FROM simulator.instrument_policies ORDER BY instrument")
	if err != nil {
		return err
	}
	defer rows.Close()
	items := make([]policy, 0, len(instruments))
	second := s.now().Unix()
	for rows.Next() {
		var id string
		var enabled bool
		var payoutBPS int
		if err := rows.Scan(&id, &enabled, &payoutBPS); err != nil {
			return err
		}
		if i, ok := s.findInstrument(id); ok && i.isOTC() {
			items = append(items, i.policy(enabled, payoutBPS, second))
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	writeJSON(w, 200, items)
	return nil
}

func (s *Service) admin(r *http.Request) (account, error) {
	user, err := s.identity(r)
	if err == nil && user.Role != "admin" {
		err = problem(403, "Administrator access required.")
	}
	return user, err
}

func (s *Service) changePolicy(w http.ResponseWriter, r *http.Request) error {
	user, err := s.admin(r)
	if err != nil {
		return err
	}
	i, ok := s.findInstrument(r.PathValue("id"))
	if !ok || !i.isOTC() {
		return problem(404, "Unknown instrument.")
	}
	var input struct {
		Enabled   *bool `json:"enabled"`
		PayoutBPS int   `json:"payoutBps"`
	}
	if err := readJSON(w, r, &input); err != nil {
		return err
	}
	if input.Enabled == nil || input.PayoutBPS < 100 || input.PayoutBPS > 9900 {
		return problem(400, "Specify availability and a payout between 1% and 99%.")
	}
	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var oldEnabled bool
	var oldPayout int
	if err := tx.QueryRow(ctx, `SELECT enabled,payout_bps FROM simulator.instrument_policies
		WHERE instrument=$1 FOR UPDATE`, i.ID).Scan(&oldEnabled, &oldPayout); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, "UPDATE simulator.instrument_policies SET enabled=$1,payout_bps=$2 WHERE instrument=$3",
		*input.Enabled, input.PayoutBPS, i.ID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO simulator.policy_audit
		(actor_id,instrument,old_enabled,new_enabled,old_payout_bps,new_payout_bps) VALUES ($1,$2,$3,$4,$5,$6)`,
		user.ID, i.ID, oldEnabled, *input.Enabled, oldPayout, input.PayoutBPS); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	writeJSON(w, 200, i.policy(*input.Enabled, input.PayoutBPS, s.now().Unix()))
	return nil
}

type auditEntry struct {
	ID         int64     `json:"id"`
	Instrument string    `json:"instrument"`
	OldEnabled bool      `json:"oldEnabled"`
	NewEnabled bool      `json:"newEnabled"`
	OldPayout  int       `json:"oldPayoutBps"`
	NewPayout  int       `json:"newPayoutBps"`
	At         time.Time `json:"at"`
}

func (s *Service) audit(w http.ResponseWriter, r *http.Request) error {
	if _, err := s.admin(r); err != nil {
		return err
	}
	rows, err := s.db.Query(r.Context(), `SELECT id,instrument,old_enabled,new_enabled,old_payout_bps,new_payout_bps,created_at
		FROM simulator.policy_audit ORDER BY id DESC LIMIT 50`)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, pgx.RowToStructByPos[auditEntry])
	if err != nil {
		return err
	}
	writeJSON(w, 200, items)
	return nil
}
