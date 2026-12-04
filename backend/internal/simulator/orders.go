package simulator

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"log"
	"net/http"
	"time"
)

type scheduledInput struct {
	predictionInput
	Mode   string `json:"mode"`
	Target int64  `json:"target"`
}

func (s *Service) scheduleOrder(w http.ResponseWriter, r *http.Request) error {
	u, e := s.identity(r)
	if e != nil {
		return e
	}
	var in scheduledInput
	if e = readJSON(w, r, &in); e != nil {
		return e
	}
	i, ok := s.findInstrument(in.Instrument)
	var key pgtype.UUID
	if !ok || !i.isOTC() || key.Scan(in.RequestKey) != nil || !key.Valid || in.Stake < 100 || in.Stake > 100000 || in.Duration < 5 || in.Duration > maxTradeDuration || in.ParentID != 0 || in.Expiry != 0 || (in.Direction != "UP" && in.Direction != "DOWN") || (in.Mode != "time" && in.Mode != "price") || in.Target <= 0 {
		return problem(400, "Invalid order details.")
	}
	ctx := r.Context()
	tx, e := s.db.Begin(ctx)
	if e != nil {
		return e
	}
	defer tx.Rollback(ctx)
	var balance int64
	var restricted bool
	if e = tx.QueryRow(ctx, "SELECT balance,suspended OR deleted_at IS NOT NULL OR workspace<>'demo' OR role<>'user' FROM simulator.accounts WHERE id=$1 FOR UPDATE", u.ID).Scan(&balance, &restricted); e != nil {
		return e
	}
	if restricted {
		return problem(403, "Customer access required.")
	}
	var id int64
	var matches bool
	e = tx.QueryRow(ctx, `SELECT id,(instrument=$3 AND direction=$4 AND stake=$5 AND duration=$6 AND mode=$7 AND target=$8) FROM simulator.pending_orders WHERE account_id=$1 AND request_key=$2`, u.ID, key, i.ID, in.Direction, in.Stake, in.Duration, in.Mode, in.Target).Scan(&id, &matches)
	if e == nil {
		if !matches {
			return problem(409, "Request key already used.")
		}
		writeJSON(w, 200, map[string]int64{"id": id})
		return nil
	}
	if !errors.Is(e, pgx.ErrNoRows) {
		return e
	}
	if balance < in.Stake {
		return problem(409, "Insufficient wallet balance.")
	}
	now := s.now().Unix()
	if in.Mode == "time" && in.Target <= now {
		return problem(400, "Choose a future opening time.")
	}
	var enabled bool
	if e = tx.QueryRow(ctx, "SELECT enabled FROM simulator.instrument_policies WHERE instrument=$1 FOR SHARE", i.ID).Scan(&enabled); e != nil {
		return e
	}
	if !enabled {
		return problem(409, "Market paused.")
	}
	e = tx.QueryRow(ctx, `INSERT INTO simulator.pending_orders(account_id,request_key,instrument,direction,stake,duration,mode,target,rising,checked_second) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, u.ID, key, i.ID, in.Direction, in.Stake, in.Duration, in.Mode, in.Target, in.Target >= i.price(now), now-1).Scan(&id)
	if e != nil {
		return e
	}
	if e = tx.Commit(ctx); e != nil {
		return e
	}
	writeJSON(w, 201, map[string]int64{"id": id})
	return nil
}
func (s *Service) orders(w http.ResponseWriter, r *http.Request) error {
	u, e := s.identity(r)
	if e != nil {
		return e
	}
	rows, e := s.db.Query(r.Context(), `SELECT id,instrument,direction,stake,duration,mode,target,status,reason,trade_id AS "tradeId" FROM simulator.pending_orders WHERE account_id=$1 ORDER BY (status='Pending') DESC,id DESC LIMIT 100`, u.ID)
	if e != nil {
		return e
	}
	items, e := pgx.CollectRows(rows, pgx.RowToMap)
	if e != nil {
		return e
	}
	writeJSON(w, 200, items)
	return nil
}
func (s *Service) cancelOrder(w http.ResponseWriter, r *http.Request) error {
	u, e := s.identity(r)
	if e != nil {
		return e
	}
	id, e := parseID(r.PathValue("id"))
	if e != nil {
		return e
	}
	tag, e := s.db.Exec(r.Context(), "UPDATE simulator.pending_orders SET status='Cancelled' WHERE account_id=$1 AND id=$2 AND status='Pending'", u.ID, id)
	if e != nil {
		return e
	}
	if tag.RowsAffected() != 1 {
		return problem(409, "Order is no longer pending.")
	}
	w.WriteHeader(204)
	return nil
}
func (s *Service) RunOrders(ctx context.Context) {
	for ctx.Err() == nil {
		second := s.now().Truncate(time.Second)
		for ctx.Err() == nil {
			e := s.checkOrder(ctx, second.Unix())
			if errors.Is(e, pgx.ErrNoRows) {
				break
			}
			if e != nil {
				log.Printf("pending order: %v", e)
				break
			}
		}
		timer := time.NewTimer(second.Add(time.Second).Sub(s.now()))
		select {
		case <-ctx.Done():
		case <-timer.C:
		}
		timer.Stop()
	}
}
func (s *Service) checkOrder(ctx context.Context, now int64) error {
	tx, e := s.db.Begin(ctx)
	if e != nil {
		return e
	}
	defer tx.Rollback(ctx)
	var in scheduledInput
	var id, uid, last int64
	var rising bool
	var key pgtype.UUID
	e = tx.QueryRow(ctx, `SELECT id,account_id,instrument,direction,stake,duration,mode,target,rising,checked_second,execution_key FROM simulator.pending_orders WHERE status='Pending' AND checked_second<$1 AND (mode='price' OR target<=$1) ORDER BY checked_second,id LIMIT 1 FOR UPDATE SKIP LOCKED`, now).Scan(&id, &uid, &in.Instrument, &in.Direction, &in.Stake, &in.Duration, &in.Mode, &in.Target, &rising, &last, &key)
	if e != nil {
		return e
	}
	i, _ := s.findInstrument(in.Instrument)
	var entrySecond int64
	if in.Mode == "time" {
		entrySecond = in.Target
	}
	end := min(now, last+3600)
	for sec := last + 1; entrySecond == 0 && sec <= end; sec++ {
		p := i.price(sec)
		if (rising && p >= in.Target) || (!rising && p <= in.Target) {
			entrySecond = sec
		}
	}
	var opened bool
	if entrySecond == 0 {
		_, e = tx.Exec(ctx, "UPDATE simulator.pending_orders SET checked_second=$2 WHERE id=$1", id, end)
	} else {
		var balance int64
		var blocked bool
		if e = tx.QueryRow(ctx, "SELECT balance,suspended OR deleted_at IS NOT NULL OR workspace<>'demo' OR role<>'user' FROM simulator.accounts WHERE id=$1 FOR UPDATE", uid).Scan(&balance, &blocked); e != nil {
			return e
		}
		var trade prediction
		if blocked {
			e = problem(403, "Account restricted.")
		} else {
			trade, e = s.openTrade(ctx, tx, uid, balance, in.predictionInput, i, key, time.Unix(entrySecond, 0))
		}
		var failure httpError
		if errors.As(e, &failure) {
			_, e = tx.Exec(ctx, "UPDATE simulator.pending_orders SET status='Rejected',reason=$2 WHERE id=$1", id, failure.message)
		} else if e == nil {
			opened = true
			_, e = tx.Exec(ctx, "UPDATE simulator.pending_orders SET status='Triggered',trade_id=$2 WHERE id=$1", id, trade.ID)
		}
	}
	if e != nil {
		return e
	}
	if e = tx.Commit(ctx); e == nil && opened {
		s.wakeSettlement()
	}
	return e
}
