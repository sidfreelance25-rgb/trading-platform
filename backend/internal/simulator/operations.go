package simulator

import (
	"crypto/sha256"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

type sessionSummary struct {
	ID        string    `json:"id"`
	ExpiresAt time.Time `json:"expiresAt"`
	Current   bool      `json:"current"`
}

func (s *Service) sessions(w http.ResponseWriter, r *http.Request) error {
	user, err := s.identity(r)
	if err != nil {
		return err
	}
	cookie, _ := r.Cookie(s.cookie("").Name)
	hash := sha256.Sum256([]byte(cookie.Value))
	rows, err := s.db.Query(r.Context(), `SELECT id::text,expires_at,token_hash=$2 AS current
		FROM simulator.sessions WHERE account_id=$1 AND expires_at>now()
		ORDER BY current DESC,expires_at DESC LIMIT 50`, user.ID, hash[:])
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, pgx.RowToStructByPos[sessionSummary])
	if err != nil {
		return err
	}
	writeJSON(w, 200, items)
	return nil
}

func (s *Service) revokeSession(w http.ResponseWriter, r *http.Request) error {
	user, err := s.identity(r)
	if err != nil {
		return err
	}
	var id pgtype.UUID
	if err := id.Scan(r.PathValue("id")); err != nil || !id.Valid {
		return problem(400, "Invalid session ID.")
	}
	tag, err := s.db.Exec(r.Context(), "DELETE FROM simulator.sessions WHERE id=$1 AND account_id=$2", id, user.ID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return problem(404, "Session not found.")
	}
	w.WriteHeader(204)
	return nil
}

func (s *Service) wallet(w http.ResponseWriter, r *http.Request) error {
	user, err := s.identity(r)
	if err != nil {
		return err
	}
	writeJSON(w, 200, map[string]any{"balance": user.Balance, "version": user.Version, "unit": "virtual"})
	return nil
}

func (s *Service) predictionDetail(w http.ResponseWriter, r *http.Request) error {
	user, err := s.identity(r)
	if err != nil {
		return err
	}
	id, err := parseID(r.PathValue("id"))
	if err != nil {
		return err
	}
	rows, err := s.db.Query(r.Context(), "SELECT "+predictionFields+" FROM simulator.predictions WHERE account_id=$1 AND id=$2", user.ID, id)
	if err != nil {
		return err
	}
	item, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByPos[prediction])
	if errors.Is(err, pgx.ErrNoRows) {
		return problem(404, "Prediction not found.")
	}
	if err != nil {
		return err
	}
	writeJSON(w, 200, item)
	return nil
}

func parseID(value string) (int64, error) {
	id, err := strconv.ParseInt(value, 10, 64)
	if err != nil || id < 1 {
		return 0, problem(400, "Invalid ID.")
	}
	return id, nil
}

type customer struct {
	ID         int64  `json:"id"`
	Email      string `json:"email"`
	Role       string `json:"role"`
	Balance    int64  `json:"balance"`
	Suspended  bool   `json:"suspended"`
	Deleted    bool   `json:"deleted"`
	Reconciled bool   `json:"reconciled"`
}

func (s *Service) customers(w http.ResponseWriter, r *http.Request) error {
	if _, err := s.admin(r); err != nil {
		return err
	}
	var after int64
	if cursor := r.URL.Query().Get("after"); cursor != "" {
		var err error
		if after, err = parseID(cursor); err != nil {
			return err
		}
	}
	query := r.URL.Query()
	search := strings.TrimSpace(query.Get("q"))
	status := query.Get("status")
	kind := query.Get("kind")
	if kind != "" && kind != "guest" && kind != "registered" {
		return problem(400, "Invalid customer type.")
	}
	if len(search) > 254 || (status != "" && status != "active" && status != "suspended" && status != "deleted") {
		return problem(400, "Invalid search or account status.")
	}
	rows, err := s.db.Query(r.Context(), `SELECT a.id,a.email,a.role,a.balance,a.suspended,a.deleted_at IS NOT NULL,
		a.balance=(SELECT COALESCE(sum(l.delta),0) FROM simulator.ledger l WHERE l.account_id=a.id)
		FROM simulator.accounts a WHERE a.role='user' AND a.id>$1
		AND ($2='' OR strpos(a.email,lower($2))>0 OR a.id::text=$2)
		AND ($3='' OR $3='active' AND NOT a.suspended AND a.deleted_at IS NULL OR $3='suspended' AND a.suspended AND a.deleted_at IS NULL OR $3='deleted' AND a.deleted_at IS NOT NULL)
		AND ($4='' OR ($4='guest') = (a.email LIKE '%@guest.invalid'))
		ORDER BY a.id LIMIT 26`, after, search, status, kind)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, pgx.RowToStructByPos[customer])
	if err != nil {
		return err
	}
	var next int64
	if len(items) > 25 {
		items = items[:25]
		next = items[24].ID
	}
	writeJSON(w, 200, map[string]any{"customers": items, "nextAfter": next})
	return nil
}

func (s *Service) changeRestriction(w http.ResponseWriter, r *http.Request) error {
	admin, err := s.admin(r)
	if err != nil {
		return err
	}
	id, err := parseID(r.PathValue("id"))
	if err != nil {
		return err
	}
	var input struct {
		Suspended *bool  `json:"suspended"`
		Reason    string `json:"reason"`
	}
	if err := readJSON(w, r, &input); err != nil {
		return err
	}
	input.Reason = strings.TrimSpace(input.Reason)
	if input.Suspended == nil || len(input.Reason) < 3 || len(input.Reason) > 300 {
		return problem(400, "Provide a restriction state and a reason of 3–300 bytes.")
	}
	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var role string
	var suspended, deleted bool
	err = tx.QueryRow(ctx, "SELECT role,suspended,deleted_at IS NOT NULL FROM simulator.accounts WHERE id=$1 FOR UPDATE", id).Scan(&role, &suspended, &deleted)
	if errors.Is(err, pgx.ErrNoRows) {
		return problem(404, "Customer not found.")
	}
	if err != nil {
		return err
	}
	if role != "user" {
		return problem(409, "Staff accounts are managed separately.")
	}
	if deleted {
		return problem(409, "This customer was deleted.")
	}
	if suspended != *input.Suspended {
		if _, err := tx.Exec(ctx, "UPDATE simulator.accounts SET suspended=$2 WHERE id=$1", id, *input.Suspended); err != nil {
			return err
		}
		if *input.Suspended {
			if _, err := tx.Exec(ctx, "DELETE FROM simulator.sessions WHERE account_id=$1", id); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, "INSERT INTO simulator.customer_audit(actor_id,account_id,suspended,reason) VALUES ($1,$2,$3,$4)", admin.ID, id, *input.Suspended, input.Reason); err != nil {
			return err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	w.WriteHeader(204)
	return nil
}

type restrictionAudit struct {
	ID        int64     `json:"id"`
	Actor     string    `json:"actor"`
	Customer  string    `json:"customer"`
	Suspended bool      `json:"suspended"`
	Reason    string    `json:"reason"`
	At        time.Time `json:"at"`
}

func (s *Service) customerAudit(w http.ResponseWriter, r *http.Request) error {
	if _, err := s.admin(r); err != nil {
		return err
	}
	rows, err := s.db.Query(r.Context(), `SELECT l.id,actor.email,customer.email,l.suspended,l.reason,l.created_at
		FROM simulator.customer_audit l JOIN simulator.accounts actor ON actor.id=l.actor_id
		JOIN simulator.accounts customer ON customer.id=l.account_id ORDER BY l.id DESC LIMIT 50`)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, pgx.RowToStructByPos[restrictionAudit])
	if err != nil {
		return err
	}
	writeJSON(w, 200, items)
	return nil
}

func (s *Service) overview(w http.ResponseWriter, r *http.Request) error {
	if _, err := s.admin(r); err != nil {
		return err
	}
	var customers, suspended, open, overdue int64
	err := s.db.QueryRow(r.Context(), `SELECT
		(SELECT count(*) FROM simulator.accounts WHERE role='user'),
		(SELECT count(*) FROM simulator.accounts WHERE role='user' AND suspended AND deleted_at IS NULL),
		(SELECT count(*) FROM simulator.predictions WHERE outcome='OPEN'),
		(SELECT count(*) FROM simulator.predictions WHERE outcome='OPEN' AND expires_at < now()-interval '2 seconds')`).
		Scan(&customers, &suspended, &open, &overdue)
	if err != nil {
		return err
	}
	writeJSON(w, 200, map[string]int64{"customers": customers, "suspended": suspended, "openTrades": open, "overdueTrades": overdue, "activeSockets": int64(len(s.wsSlots))})
	return nil
}
