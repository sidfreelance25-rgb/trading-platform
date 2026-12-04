package simulator

import (
	"context"
	"errors"
	"log"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

type prediction struct {
	AccountType string     `json:"accountType"`
	ParentID    int64      `json:"parentId,omitempty"`
	ID          int64      `json:"id"`
	Instrument  string     `json:"instrument"`
	Direction   string     `json:"direction"`
	Stake       int64      `json:"stake"`
	Duration    int        `json:"duration"`
	PayoutBPS   int        `json:"payoutBps"`
	Entry       int64      `json:"entry"`
	EntrySecond int64      `json:"entrySecond"`
	EntryAt     time.Time  `json:"entryAt"`
	SettledAt   *time.Time `json:"settledAt"`
	ExpiresAt   time.Time  `json:"expiresAt"`
	Outcome     string     `json:"outcome"`
	Exit        *int64     `json:"exit"`
	ExitSecond  *int64     `json:"exitSecond"`
	Credit      int64      `json:"credit"`
}

const predictionFields = `'demo'::text,coalesce(parent_id,0),id,instrument,direction,stake,duration,payout_bps,entry,entry_second,COALESCE(entry_at,expires_at-duration*interval '1 second'),settled_at,expires_at,outcome,exit,exit_second,credit`

const maxTradeDuration = 14400

type predictionInput struct {
	parentExpiry time.Time
	ParentID     int64  `json:"parentId,omitempty"`
	Expiry       int64  `json:"expiry,omitempty"`
	Instrument   string `json:"instrument"`
	Direction    string `json:"direction"`
	Stake        int64  `json:"stake"`
	Duration     int    `json:"duration"`
	RequestKey   string `json:"requestKey"`
}

func (s *Service) listPredictions(w http.ResponseWriter, r *http.Request) error {
	user, err := s.identity(r)
	if err != nil {
		return err
	}
	rows, err := s.db.Query(r.Context(), `SELECT `+predictionFields+` FROM simulator.predictions
		WHERE account_id=$1 ORDER BY (outcome='OPEN') DESC,id DESC LIMIT 50`, user.ID)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, pgx.RowToStructByPos[prediction])
	if err != nil {
		return err
	}
	writeJSON(w, 200, items)
	return nil
}

func (s *Service) placePrediction(w http.ResponseWriter, r *http.Request) error {
	user, err := s.identity(r)
	if err != nil {
		return err
	}
	if user.Role != "user" {
		return problem(403, "Customer account required.")
	}
	var input predictionInput
	if err := readJSON(w, r, &input); err != nil {
		return err
	}
	i, exists := s.findInstrument(input.Instrument)
	var key pgtype.UUID
	keyErr := key.Scan(input.RequestKey)
	if !exists || keyErr != nil || !key.Valid || (input.Direction != "UP" && input.Direction != "DOWN") ||
		input.Stake < 100 || input.Stake > 100_000 || input.Duration < 5 || input.Duration > maxTradeDuration {
		return problem(400, "Select a market, direction, a duration from 5 seconds to 4 hours, and an amount between 1 and 1,000 units.")
	}

	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	// This lock serializes duplicate requests and concurrent debits for the account.
	var balance int64
	var suspended bool
	if err := tx.QueryRow(ctx, "SELECT balance,(suspended OR deleted_at IS NOT NULL OR workspace<>'demo' OR role<>'user') FROM simulator.accounts WHERE id=$1 FOR UPDATE", user.ID).Scan(&balance, &suspended); err != nil {
		return err
	}
	if suspended {
		return problem(403, "Account access is restricted.")
	}
	rows, err := tx.Query(ctx, `SELECT `+predictionFields+` FROM simulator.predictions WHERE account_id=$1 AND request_key=$2`, user.ID, key)
	if err != nil {
		return err
	}
	prior, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByPos[prediction])
	if err == nil {
		if prior.ParentID != input.ParentID || prior.Instrument != input.Instrument || prior.Direction != input.Direction || prior.Stake != input.Stake || (input.Expiry == 0 && prior.Duration != input.Duration) || (input.Expiry != 0 && prior.ExpiresAt.Unix() != input.Expiry) {
			return problem(409, "That request key belongs to a different prediction.")
		}
		writeJSON(w, 200, prior)
		return nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if input.ParentID != 0 {
		var valid bool
		err = tx.QueryRow(ctx, `SELECT outcome='OPEN' AND expires_at>$2 AND instrument=$3 AND direction=$4 AND stake=$5 AND duration=$6,expires_at
			FROM simulator.predictions WHERE account_id=$1 AND id=$7 FOR UPDATE`,
			user.ID, s.now(), input.Instrument, input.Direction, input.Stake, input.Duration, input.ParentID).Scan(&valid, &input.parentExpiry)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && (!valid || input.Expiry != 0)) {
			return problem(409, "This trade is no longer eligible to double up.")
		}
		if err != nil {
			return err
		}
	}
	created, err := s.openTrade(ctx, tx, user.ID, balance, input, i, key, time.Time{})
	if err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	s.wakeSettlement()
	s.metrics.accepted.Add(1)
	writeJSON(w, 201, created)
	return nil
}

func (s *Service) openTrade(ctx context.Context, tx pgx.Tx, accountID, balance int64, input predictionInput, i instrument, key pgtype.UUID, at time.Time) (prediction, error) {
	if !i.isOTC() {
		return prediction{}, problem(409, "This market is retired. Select an OTC market.")
	}
	if input.Stake > balance {
		return prediction{}, problem(409, "Insufficient virtual balance.")
	}
	var enabled bool
	var payout int
	if err := tx.QueryRow(ctx, `SELECT enabled,payout_bps FROM simulator.instrument_policies
		WHERE instrument=$1 FOR SHARE`, i.ID).Scan(&enabled, &payout); err != nil {
		return prediction{}, err
	}
	if !enabled {
		return prediction{}, problem(409, "This market is paused.")
	}
	var openCount int
	if err := tx.QueryRow(ctx, "SELECT count(*) FROM simulator.predictions WHERE account_id=$1 AND outcome='OPEN'", accountID).Scan(&openCount); err != nil {
		return prediction{}, err
	}
	if openCount >= 20 {
		return prediction{}, problem(409, "Wait for an open prediction to settle.")
	}
	if at.IsZero() {
		at = s.now()
	}
	at = at.UTC().Truncate(time.Microsecond)
	if input.ParentID != 0 && !at.Before(input.parentExpiry) {
		return prediction{}, problem(409, "The original trade has expired.")
	}
	expires := at.Add(time.Duration(input.Duration) * time.Second)
	if input.Expiry != 0 {
		expires = time.Unix(input.Expiry, 0).UTC()
		remaining := expires.Sub(at)
		if remaining < 5*time.Second || remaining > maxTradeDuration*time.Second {
			return prediction{}, problem(400, "Choose an expiry between 5 seconds and 4 hours from now.")
		}
		input.Duration = int((remaining + time.Second - time.Microsecond) / time.Second)
	}
	rows, err := tx.Query(ctx, `INSERT INTO simulator.predictions
		(account_id,request_key,instrument,direction,stake,duration,payout_bps,entry,entry_second,expires_at,entry_at,parent_id)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,nullif($12::bigint,0)) RETURNING `+predictionFields,
		accountID, key, i.ID, input.Direction, input.Stake, input.Duration, payout, i.price(at.Unix()), at.Unix(),
		expires, at, input.ParentID)
	if err != nil {
		return prediction{}, err
	}
	created, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByPos[prediction])
	if err != nil {
		return prediction{}, err
	}
	if err := postLedger(ctx, tx, accountID, &created.ID, -input.Stake, "STAKE"); err != nil {
		return prediction{}, err
	}
	return created, nil
}

func postLedger(ctx context.Context, tx pgx.Tx, accountID int64, predictionID *int64, delta int64, kind string) error {
	var balance, version int64
	err := tx.QueryRow(ctx, `UPDATE simulator.accounts SET balance=balance+$1,version=version+1 WHERE id=$2
		RETURNING balance,version`, delta, accountID).Scan(&balance, &version)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO simulator.ledger (account_id,version,kind,delta,balance,prediction_id)
		VALUES ($1,$2,$3,$4,$5,$6)`, accountID, version, kind, delta, balance, predictionID)
	return err
}

func result(p prediction, exit int64) (string, int64) {
	if exit == p.Entry {
		return "REFUND", p.Stake
	}
	if (p.Direction == "UP" && exit > p.Entry) || (p.Direction == "DOWN" && exit < p.Entry) {
		return "WIN", p.Stake + p.Stake*int64(p.PayoutBPS)/10_000
	}
	return "LOSS", 0
}

func (s *Service) wakeSettlement() {
	select {
	case s.settlementWake <- struct{}{}:
	default:
	}
}

func (s *Service) RunSettlement(ctx context.Context) {
	for ctx.Err() == nil {
		delay := 500 * time.Millisecond
		err := s.settleDue(ctx)
		if err == nil {
			var next *time.Time
			err = s.db.QueryRow(ctx, `SELECT min(expires_at) FROM simulator.predictions WHERE outcome='OPEN'`).Scan(&next)
			if err == nil && next != nil {
				delay = max(20*time.Millisecond, min(delay, next.Sub(s.now())))
			}
		}
		if err != nil && ctx.Err() == nil {
			s.metrics.settlementErrors.Add(1)
			log.Printf("settlement: %T: %v", err, err)
		}
		timer := time.NewTimer(delay)
		select {
		case <-ctx.Done():
		case <-s.settlementWake:
		case <-timer.C:
		}
		timer.Stop()
	}
}

func (s *Service) settleDue(ctx context.Context) error {
	rows, err := s.db.Query(ctx, `SELECT id FROM simulator.predictions WHERE outcome='OPEN' AND expires_at<=$1
		ORDER BY expires_at,id LIMIT 100`, s.now())
	if err != nil {
		return err
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[int64])
	if err != nil {
		return err
	}
	var failures error
	for _, id := range ids {
		attempt, cancel := context.WithTimeout(ctx, 3*time.Second)
		failures = errors.Join(failures, s.settleOne(attempt, id))
		cancel()
	}
	return failures
}

func (s *Service) settleOne(ctx context.Context, id int64) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var accountID int64
	var p prediction
	err = tx.QueryRow(ctx, `SELECT account_id,instrument,direction,stake,payout_bps,entry,expires_at
		FROM simulator.predictions WHERE id=$1 AND outcome='OPEN' AND expires_at<=$2 FOR UPDATE SKIP LOCKED`, id, s.now()).
		Scan(&accountID, &p.Instrument, &p.Direction, &p.Stake, &p.PayoutBPS, &p.Entry, &p.ExpiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	// A busy wallet should not hold up settlement for other accounts.
	var lockedID int64
	err = tx.QueryRow(ctx, "SELECT id FROM simulator.accounts WHERE id=$1 FOR UPDATE SKIP LOCKED", accountID).Scan(&lockedID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	i, ok := s.findInstrument(p.Instrument)
	outcome, credit := "REFUND", p.Stake
	var exit, second *int64
	if ok {
		tick := p.ExpiresAt.Unix()
		price := i.price(tick)
		exit, second = &price, &tick
		outcome, credit = result(p, price)
	}
	_, err = tx.Exec(ctx, `UPDATE simulator.predictions SET outcome=$2,exit=$3,exit_second=$4,credit=$5,settled_at=$6 WHERE id=$1`,
		id, outcome, exit, second, credit, s.now())
	if err != nil {
		return err
	}
	if err := postLedger(ctx, tx, accountID, &id, credit, outcome); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	s.metrics.settlementDelayMicros.Add(uint64(max(0, s.now().Sub(p.ExpiresAt).Microseconds())))
	s.metrics.settled.Add(1)
	return nil
}
