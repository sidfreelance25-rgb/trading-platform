package simulator

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"net/http"
	"net/mail"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/crypto/argon2"
)

const openingBalance = 1_000_000
const sessionLifetime = 12 * time.Hour

type account struct {
	Workspace string `json:"-"`
	ID        int64  `json:"id,string"`
	Email     string `json:"email"`
	Role      string `json:"role"`
	Balance   int64  `json:"balance"`
	Version   int64  `json:"version"`
}

type credentials struct {
	Name     string `json:"name"`
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (s *Service) acquireAuth() bool {
	s.authMu.Lock()
	defer s.authMu.Unlock()
	now := s.now()
	if now.Sub(s.authWindow) >= time.Minute {
		s.authWindow, s.authCount = now, 0
	}
	if s.authCount >= 120 {
		return false
	}
	select {
	case s.authSlots <- struct{}{}:
		s.authCount++
		return true
	default:
		return false
	}
}

func passwordKey(password string, salt []byte) []byte {
	return argon2.IDKey([]byte(password), salt, 2, 32*1024, 1, 32)
}

func (s *Service) register(w http.ResponseWriter, r *http.Request) error {
	var input credentials
	if err := readJSON(w, r, &input); err != nil {
		return err
	}
	email, err := validateCredentials(input)
	if err != nil {
		return err
	}
	name := strings.TrimSpace(input.Name)
	if name == "" || utf8.RuneCountInString(name) > 100 {
		return problem(400, "Enter a name of up to 100 characters.")
	}
	return s.openAccount(w, r, email, input.Password, name)
}

func validateCredentials(input credentials) (string, error) {
	email := strings.ToLower(strings.TrimSpace(input.Email))
	address, err := mail.ParseAddress(email)
	if strings.HasSuffix(email, "@guest.invalid") || err != nil || address.Address != email || len(email) > 254 || utf8.RuneCountInString(input.Password) < 6 || len(input.Password) > 128 {
		return "", problem(400, "Enter a valid email address and a password of 6–128 characters.")
	}
	return email, nil
}

func (s *Service) demo(w http.ResponseWriter, r *http.Request) error {
	user, err := s.sessionIdentity(r)
	if err == nil {
		if user.Workspace == "real" {
			w.WriteHeader(204)
			return nil
		}
		writeJSON(w, 200, user)
		return nil
	}
	var failure httpError
	if !errors.As(err, &failure) || failure.code != 401 {
		return err
	}
	return s.openAccount(w, r, strings.ToLower(rand.Text())+"@guest.invalid", rand.Text(), "")
}

func (s *Service) openAccount(w http.ResponseWriter, r *http.Request, email, password, name string) error {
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
	user, err := insertAccount(ctx, tx, email, password, name)
	if err != nil {
		return err
	}
	cookie, err := s.createSession(ctx, tx, user.ID)
	if err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	http.SetCookie(w, cookie)
	writeJSON(w, 201, user)
	return nil
}

func insertAccount(ctx context.Context, tx pgx.Tx, email, password, name string) (account, error) {
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return account{}, err
	}
	hash := base64.RawStdEncoding.EncodeToString(append(salt, passwordKey(password, salt)...))
	var user account
	err := tx.QueryRow(ctx, `INSERT INTO simulator.accounts (email, password_hash, balance, name)
		VALUES ($1,$2,$3,$4) RETURNING id,email,role,balance,version`, email, hash, openingBalance, name).
		Scan(&user.ID, &user.Email, &user.Role, &user.Balance, &user.Version)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return account{}, problem(409, "An account already exists for that address.")
		}
		return account{}, err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO simulator.ledger (account_id,version,kind,delta,balance)
		VALUES ($1,1,'OPENING',$2,$2)`, user.ID, openingBalance); err != nil {
		return account{}, err
	}
	return user, nil
}

func (s *Service) login(w http.ResponseWriter, r *http.Request) error {
	return s.loginAccount(w, r, false)
}

func (s *Service) adminLogin(w http.ResponseWriter, r *http.Request) error {
	return s.loginAccount(w, r, true)
}

func (s *Service) loginAccount(w http.ResponseWriter, r *http.Request, adminOnly bool) error {
	var input credentials
	if err := readJSON(w, r, &input); err != nil {
		return err
	}
	if !s.acquireAuth() {
		return problem(429, "Too many authentication requests. Try again shortly.")
	}
	defer func() { <-s.authSlots }()
	ctx := r.Context()
	var user account
	var hash string
	email := strings.ToLower(strings.TrimSpace(input.Email))
	if len(email) > 254 {
		email = ""
	}
	err := s.db.QueryRow(ctx, `SELECT id,email,role,balance,version,password_hash
		FROM simulator.accounts WHERE email=$1 AND deleted_at IS NULL`, email).
		Scan(&user.ID, &user.Email, &user.Role, &user.Balance, &user.Version, &hash)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if adminOnly || user.Role == "admin" {
		return s.verifyAdminLogin(w, r, user, hash, input.Password)
	}
	if len(input.Password) > 128 {
		return problem(401, "Email or password is incorrect.")
	}
	matches := matchesPassword(input.Password, hash)
	if err != nil || !matches {
		return problem(401, "Email or password is incorrect.")
	}
	cookie, err := s.createSession(ctx, s.db, user.ID)
	if err != nil {
		return err
	}
	http.SetCookie(w, cookie)
	writeJSON(w, 200, user)
	return nil
}

func matchesPassword(password, hash string) bool {
	saved, _ := base64.RawStdEncoding.DecodeString(hash)
	if len(saved) != 48 {
		saved = make([]byte, 48)
	}
	return subtle.ConstantTimeCompare(passwordKey(password, saved[:16]), saved[16:]) == 1
}

func (s *Service) closeOwnAccount(w http.ResponseWriter, r *http.Request) error {
	user, err := s.identity(r)
	if err != nil {
		return err
	}
	if user.Role != "user" || strings.HasSuffix(user.Email, "@guest.invalid") {
		return problem(403, "Only registered customer accounts can be deleted here.")
	}
	var input struct {
		Password string `json:"password"`
	}
	if err := readJSON(w, r, &input); err != nil {
		return err
	}
	if input.Password == "" || len(input.Password) > 128 {
		return problem(400, "Enter your current password.")
	}
	if !s.acquireAuth() {
		return problem(429, "Too many authentication requests. Try again shortly.")
	}
	defer func() { <-s.authSlots }()
	ctx := r.Context()
	var hash string
	if err := s.db.QueryRow(ctx, "SELECT password_hash FROM simulator.accounts WHERE id=$1", user.ID).Scan(&hash); err != nil {
		return err
	}
	if !matchesPassword(input.Password, hash) {
		return problem(403, "Password is incorrect.")
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var id int64
	err = tx.QueryRow(ctx, `SELECT id FROM simulator.accounts
		WHERE id=$1 AND role='user' AND NOT suspended AND password_hash=$2 FOR UPDATE`, user.ID, hash).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return problem(409, "Account access has changed.")
	}
	if err != nil {
		return err
	}
	if err := archiveCustomer(ctx, tx, id); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO simulator.admin_actions(actor_id,account_id,action,reason)
		VALUES ($1,$1,'DELETE','Deleted by account owner')`, id); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	cookie := s.cookie("")
	cookie.MaxAge = -1
	http.SetCookie(w, cookie)
	w.WriteHeader(204)
	return nil
}

func (s *Service) createSession(ctx context.Context, db interface {
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
}, id int64) (*http.Cookie, error) {
	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		return nil, err
	}
	token := base64.RawURLEncoding.EncodeToString(key)
	hash := sha256.Sum256([]byte(token))
	expiry := s.now().Add(sessionLifetime)
	tag, err := db.Exec(ctx, `INSERT INTO simulator.sessions (token_hash,account_id,expires_at)
		SELECT $1,id,$3 FROM simulator.accounts WHERE id=$2 AND NOT suspended FOR SHARE`, hash[:], id, expiry)
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() == 0 {
		return nil, problem(403, "Account access is restricted.")
	}
	cookie := s.cookie(token)
	cookie.Expires = expiry
	cookie.MaxAge = int(sessionLifetime.Seconds())
	return cookie, nil
}

func (s *Service) cookie(value string) *http.Cookie {
	return &http.Cookie{Name: "simulator_session", Value: value, Path: "/", HttpOnly: true, Secure: s.secure, SameSite: http.SameSiteStrictMode}
}

func (s *Service) logout(w http.ResponseWriter, r *http.Request) error {
	if cookie, err := r.Cookie(s.cookie("").Name); err == nil {
		hash := sha256.Sum256([]byte(cookie.Value))
		if _, err := s.db.Exec(r.Context(), "DELETE FROM simulator.sessions WHERE token_hash=$1", hash[:]); err != nil {
			return err
		}
	}
	cookie := s.cookie("")
	cookie.MaxAge = -1
	http.SetCookie(w, cookie)
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (s *Service) identity(r *http.Request) (account, error) {
	user, err := s.sessionIdentity(r)
	if err == nil && user.Workspace == "real" {
		return account{}, problem(409, "Switch to Demo to access the virtual account.")
	}
	return user, err
}

func (s *Service) sessionIdentity(r *http.Request) (account, error) {
	cookie, err := r.Cookie(s.cookie("").Name)
	if err != nil {
		return account{}, problem(401, "Sign in to continue.")
	}
	hash := sha256.Sum256([]byte(cookie.Value))
	var user account
	err = s.db.QueryRow(r.Context(), `SELECT a.id,a.email,a.role,a.balance,a.version,a.workspace
		FROM simulator.sessions s JOIN simulator.accounts a ON a.id=s.account_id
		WHERE s.token_hash=$1 AND s.expires_at>now() AND NOT a.suspended`, hash[:]).
		Scan(&user.ID, &user.Email, &user.Role, &user.Balance, &user.Version, &user.Workspace)
	if errors.Is(err, pgx.ErrNoRows) {
		return user, problem(401, "Sign in to continue.")
	}
	return user, err
}

func (s *Service) me(w http.ResponseWriter, r *http.Request) error {
	user, err := s.identity(r)
	if err != nil {
		return err
	}
	writeJSON(w, 200, user)
	return nil
}

func (s *Service) tradingAccounts(w http.ResponseWriter, r *http.Request) error {
	user, err := s.sessionIdentity(r)
	if err != nil {
		return err
	}
	type summary struct {
		Owner       string `json:"owner"`
		OwnerID     int64  `json:"ownerId,string"`
		Type        string `json:"type"`
		Name        string `json:"name"`
		Balance     *int64 `json:"balance"`
		Selected    bool   `json:"selected"`
		Unavailable string `json:"unavailable,omitempty"`
	}
	writeJSON(w, 200, []summary{
		{Owner: user.Email, OwnerID: user.ID, Type: "demo", Name: "Practice account", Balance: &user.Balance, Selected: user.Workspace == "demo"},
		{Owner: user.Email, OwnerID: user.ID, Type: "real", Name: "Broker account", Selected: user.Workspace == "real", Unavailable: "No broker connected"},
	})
	return nil
}

func (s *Service) selectTradingAccount(w http.ResponseWriter, r *http.Request) error {
	user, err := s.sessionIdentity(r)
	if err != nil {
		return err
	}
	if user.Role != "user" {
		return problem(403, "Customer account required.")
	}
	var input struct {
		Type string `json:"type"`
	}
	if err := readJSON(w, r, &input); err != nil {
		return err
	}
	if input.Type != "demo" && input.Type != "real" {
		return problem(400, "Unknown account type.")
	}
	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var current string
	if err := tx.QueryRow(ctx, "SELECT workspace FROM simulator.accounts WHERE id=$1 FOR UPDATE", user.ID).Scan(&current); err != nil {
		return err
	}
	if current != input.Type {
		var exposure bool
		err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM simulator.predictions WHERE account_id=$1 AND outcome='OPEN')
			OR EXISTS(SELECT 1 FROM simulator.pending_orders WHERE account_id=$1 AND status='Pending')`, user.ID).Scan(&exposure)
		if err != nil {
			return err
		}
		if exposure {
			return problem(409, "Settle active trades and cancel pending orders before switching accounts.")
		}
		if _, err := tx.Exec(ctx, "UPDATE simulator.accounts SET workspace=$2 WHERE id=$1", user.ID, input.Type); err != nil {
			return err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

type ledgerEntry struct {
	Version int64     `json:"version"`
	Kind    string    `json:"kind"`
	Delta   int64     `json:"delta"`
	Balance int64     `json:"balance"`
	At      time.Time `json:"at"`
}

func (s *Service) ledger(w http.ResponseWriter, r *http.Request) error {
	user, err := s.identity(r)
	if err != nil {
		return err
	}
	rows, err := s.db.Query(r.Context(), `SELECT version,kind,delta,balance,created_at FROM simulator.ledger
		WHERE account_id=$1 ORDER BY version DESC LIMIT 50`, user.ID)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, pgx.RowToStructByPos[ledgerEntry])
	if err != nil {
		return err
	}
	writeJSON(w, 200, items)
	return nil
}

func (s *Service) accountSocket(w http.ResponseWriter, r *http.Request) error {
	user, err := s.identity(r)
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
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	last := int64(0)
	for {
		if user.Version != last {
			writeCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
			err := wsjson.Write(writeCtx, conn, user)
			cancel()
			if err != nil {
				return nil
			}
			last = user.Version
		}
		select {
		case <-ctx.Done():
			return nil
		case <-ticker.C:
			checkCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
			user, err = s.identity(r.WithContext(checkCtx))
			cancel()
			if err != nil {
				return nil
			}
		}
	}
}

func (s *Service) resetWallet(w http.ResponseWriter, r *http.Request) error {
	user, err := s.identity(r)
	if err != nil {
		return err
	}
	if user.Role != "user" {
		return problem(403, "Customer account required.")
	}
	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var suspended bool
	if err := tx.QueryRow(ctx, "SELECT balance,version,suspended OR workspace<>'demo' FROM simulator.accounts WHERE id=$1 FOR UPDATE", user.ID).
		Scan(&user.Balance, &user.Version, &suspended); err != nil {
		return err
	}
	if suspended {
		return problem(403, "Account access is restricted.")
	}
	var open, onCooldown bool
	err = tx.QueryRow(ctx, `SELECT
		EXISTS (SELECT 1 FROM simulator.predictions WHERE account_id=$1 AND outcome='OPEN'),
		EXISTS (SELECT 1 FROM simulator.ledger WHERE account_id=$1 AND kind='RESET' AND created_at > now()-interval '1 hour')`, user.ID).
		Scan(&open, &onCooldown)
	if err != nil {
		return err
	}
	if open || onCooldown {
		return problem(409, "Reset is available once per hour and requires all predictions to be settled.")
	}
	if user.Balance != openingBalance {
		delta := openingBalance - user.Balance
		if err := postLedger(ctx, tx, user.ID, nil, delta, "RESET"); err != nil {
			return err
		}
		user.Balance = openingBalance
		user.Version++
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	writeJSON(w, 200, user)
	return nil
}
