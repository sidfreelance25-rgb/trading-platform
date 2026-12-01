package simulator

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

func (s *Service) createCustomer(w http.ResponseWriter, r *http.Request) error {
	actor, err := s.admin(r)
	if err != nil {
		return err
	}
	var input credentials
	if err := readJSON(w, r, &input); err != nil {
		return err
	}
	email, err := validateCredentials(input)
	if err != nil {
		return err
	}
	if !s.acquireAuth() {
		return problem(429, "Too many authentication requests. Try again shortly.")
	}
	defer func() { <-s.authSlots }()
	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	user, err := insertAccount(ctx, tx, email, input.Password, "")
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO simulator.admin_actions(actor_id,account_id,action,reason)
		VALUES ($1,$2,'CREATE','Account created')`, actor.ID, user.ID); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	writeJSON(w, 201, map[string]any{"id": user.ID, "email": user.Email})
	return nil
}

type managementInput struct {
	Reason     string `json:"reason"`
	Amount     int64  `json:"amount,omitempty"`
	RequestKey string `json:"requestKey,omitempty"`
}

func (s *Service) creditCustomer(w http.ResponseWriter, r *http.Request) error {
	return s.changeCustomer(w, r, "CREDIT")
}

func (s *Service) deleteCustomer(w http.ResponseWriter, r *http.Request) error {
	return s.changeCustomer(w, r, "DELETE")
}

func (s *Service) changeCustomer(w http.ResponseWriter, r *http.Request, action string) error {
	actor, err := s.admin(r)
	if err != nil {
		return err
	}
	id, err := parseID(r.PathValue("id"))
	if err != nil {
		return err
	}
	var input managementInput
	if err := readJSON(w, r, &input); err != nil {
		return err
	}
	input.Reason = strings.TrimSpace(input.Reason)
	if len(input.Reason) < 3 || len(input.Reason) > 300 {
		return problem(400, "Provide a reason of 3–300 bytes.")
	}
	var key pgtype.UUID
	if action == "CREDIT" && (input.Amount < 1 || input.Amount > 100_000_000 || key.Scan(input.RequestKey) != nil || !key.Valid) {
		return problem(400, "Enter a valid credit from 0.01 to 1,000,000 virtual units and a request ID.")
	}
	if action == "DELETE" && (input.Amount != 0 || input.RequestKey != "") {
		return problem(400, "Provide only the deletion reason.")
	}
	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var role string
	var deleted bool
	err = tx.QueryRow(ctx, "SELECT role,deleted_at IS NOT NULL FROM simulator.accounts WHERE id=$1 FOR UPDATE", id).Scan(&role, &deleted)
	if errors.Is(err, pgx.ErrNoRows) {
		return problem(404, "Customer not found.")
	}
	if err != nil {
		return err
	}
	if role != "user" {
		return problem(409, "Staff accounts are managed separately.")
	}
	if action == "CREDIT" {
		var amount, originalActor int64
		var reason string
		err := tx.QueryRow(ctx, "SELECT amount,actor_id,reason FROM simulator.admin_actions WHERE account_id=$1 AND request_key=$2", id, key).
			Scan(&amount, &originalActor, &reason)
		if err == nil {
			if amount != input.Amount || originalActor != actor.ID || reason != input.Reason {
				return problem(409, "This request ID was used for a different credit.")
			}
			w.WriteHeader(204)
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
	}
	if deleted {
		if action == "DELETE" {
			w.WriteHeader(204)
			return nil
		}
		return problem(409, "This customer was deleted.")
	}
	if action == "CREDIT" {
		if err := postLedger(ctx, tx, id, nil, input.Amount, "ADMIN_CREDIT"); err != nil {
			return err
		}
	} else {
		if err := archiveCustomer(ctx, tx, id); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `INSERT INTO simulator.admin_actions(actor_id,account_id,action,amount,reason,request_key)
		VALUES ($1,$2,$3,$4,$5,$6)`, actor.ID, id, action, input.Amount, input.Reason, key); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	w.WriteHeader(204)
	return nil
}

func archiveCustomer(ctx context.Context, tx pgx.Tx, id int64) error {
	if _, err := tx.Exec(ctx, "UPDATE simulator.accounts SET deleted_at=now(),suspended=true WHERE id=$1", id); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, "DELETE FROM simulator.sessions WHERE account_id=$1", id)
	return err
}

type adminRecord struct {
	ID        int64     `json:"id"`
	AccountID int64     `json:"accountId"`
	Email     string    `json:"email"`
	Deleted   bool      `json:"deleted"`
	Kind      string    `json:"kind"`
	Amount    int64     `json:"amount"`
	Balance   int64     `json:"balance"`
	At        time.Time `json:"at"`
	Market    string    `json:"market,omitempty"`
	Direction string    `json:"direction,omitempty"`
	TradeID   *int64    `json:"tradeId,omitempty"`
	Actor     string    `json:"actor,omitempty"`
	Reason    string    `json:"reason,omitempty"`
	Duration  *int      `json:"duration,omitempty"`
	Entry     *int64    `json:"entry,omitempty"`
	Exit      *int64    `json:"exit,omitempty"`
}

func (s *Service) adminTransactions(w http.ResponseWriter, r *http.Request) error {
	return s.adminHistory(w, r, `SELECT l.id,a.id,a.email,a.deleted_at IS NOT NULL,l.kind,l.delta,l.balance,l.created_at,
		'', '',l.prediction_id,'','',NULL,NULL,NULL
		FROM simulator.ledger l JOIN simulator.accounts a ON a.id=l.account_id
		WHERE ($1::bigint=0 OR a.id=$1) AND ($2::bigint=0 OR l.id<$2) AND ($3='' OR l.kind=$3)
		AND ($4='' OR strpos(a.email,lower($4))>0) AND (NOT $6 OR a.deleted_at IS NOT NULL) AND $5='' ORDER BY l.id DESC LIMIT 26`)
}

func (s *Service) adminTrades(w http.ResponseWriter, r *http.Request) error {
	return s.adminHistory(w, r, `SELECT p.id,a.id,a.email,a.deleted_at IS NOT NULL,p.outcome,p.stake,p.credit,to_timestamp(p.entry_second),
		p.instrument,p.direction,p.id,'','',p.duration,p.entry,p.exit
		FROM simulator.predictions p JOIN simulator.accounts a ON a.id=p.account_id
		WHERE ($1::bigint=0 OR a.id=$1) AND ($2::bigint=0 OR p.id<$2) AND ($3='' OR p.outcome=$3)
		AND ($4='' OR strpos(a.email,lower($4))>0) AND (NOT $6 OR a.deleted_at IS NOT NULL) AND ($5='' OR p.instrument=upper($5))
		ORDER BY p.id DESC LIMIT 26`)
}

func (s *Service) adminActions(w http.ResponseWriter, r *http.Request) error {
	return s.adminHistory(w, r, `SELECT l.id,a.id,a.email,a.deleted_at IS NOT NULL,l.action,l.amount,0,l.created_at,'','',NULL,actor.email,l.reason,NULL,NULL,NULL
		FROM simulator.admin_actions l JOIN simulator.accounts a ON a.id=l.account_id JOIN simulator.accounts actor ON actor.id=l.actor_id
		WHERE ($1::bigint=0 OR a.id=$1) AND ($2::bigint=0 OR l.id<$2) AND ($3='' OR l.action=$3)
		AND ($4='' OR strpos(a.email,lower($4))>0) AND (NOT $6 OR a.deleted_at IS NOT NULL) AND $5='' ORDER BY l.id DESC LIMIT 26`)
}

func (s *Service) adminHistory(w http.ResponseWriter, r *http.Request, sql string) error {
	if _, err := s.admin(r); err != nil {
		return err
	}
	query := r.URL.Query()
	var accountID, before int64
	var err error
	if value := query.Get("accountId"); value != "" {
		if accountID, err = parseID(value); err != nil {
			return err
		}
	}
	if value := query.Get("before"); value != "" {
		if before, err = parseID(value); err != nil {
			return err
		}
	}
	kind, search, market := query.Get("kind"), strings.TrimSpace(query.Get("q")), query.Get("market")
	if len(kind) > 24 || len(search) > 254 || len(market) > 32 {
		return problem(400, "Invalid history filter.")
	}
	status := query.Get("status")
	if status != "" && status != "deleted" {
		return problem(400, "Invalid account status filter.")
	}
	rows, err := s.db.Query(r.Context(), sql, accountID, before, kind, search, market, status == "deleted")
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, pgx.RowToStructByPos[adminRecord])
	if err != nil {
		return err
	}
	var next int64
	if len(items) > 25 {
		items = items[:25]
		next = items[24].ID
	}
	writeJSON(w, 200, map[string]any{"items": items, "nextBefore": next})
	return nil
}
