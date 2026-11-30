package simulator

import (
	"errors"
	"math"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const adminFailureLimit = 5
const adminLockout = 15 * time.Minute

func (s *Service) ConfigureTrustedProxies(value string) error {
	if strings.TrimSpace(value) == "" {
		return nil
	}
	var prefixes []netip.Prefix
	for _, entry := range strings.Split(value, ",") {
		prefix, err := netip.ParsePrefix(strings.TrimSpace(entry))
		if err != nil || prefix.Bits() == 0 {
			return errors.New("invalid TRUSTED_PROXY_CIDRS")
		}
		prefixes = append(prefixes, prefix)
	}
	s.trustedProxies = prefixes
	return nil
}

func (s *Service) clientIP(r *http.Request) netip.Addr {
	peer, err := netip.ParseAddrPort(r.RemoteAddr)
	if err != nil {
		return netip.Addr{}
	}
	ip := peer.Addr().Unmap()
	forwarded := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
	for i := len(forwarded) - 1; i >= 0; i-- {
		trusted := false
		for _, proxy := range s.trustedProxies {
			trusted = trusted || proxy.Contains(ip)
		}
		if !trusted {
			break
		}
		next, err := netip.ParseAddr(strings.TrimSpace(forwarded[i]))
		if err != nil || next.Zone() != "" {
			break
		}
		ip = next.Unmap()
	}
	return ip
}

func (s *Service) verifyAdminLogin(w http.ResponseWriter, r *http.Request, user account, hash, password string) error {
	ip := s.clientIP(r)
	if !ip.IsValid() {
		return problem(400, "Unable to determine the sign-in address.")
	}
	ctx := r.Context()
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	// Serialize verification across app instances before checking a password.
	if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1, 502719))", ip.String()); err != nil {
		return err
	}
	now := s.now()
	var failures int
	var expires time.Time
	err = tx.QueryRow(ctx, "SELECT failures,expires_at FROM simulator.admin_login_limits WHERE ip=$1 AND expires_at>$2", ip, now).
		Scan(&failures, &expires)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if failures >= adminFailureLimit {
		return adminBlocked(w, expires.Sub(now))
	}

	match := len(password) <= 128 && matchesPassword(password, hash)
	if user.Role != "admin" || !match {
		if failures == 0 || failures+1 == adminFailureLimit {
			expires = now.Add(adminLockout)
		}
		_, err := tx.Exec(ctx, `INSERT INTO simulator.admin_login_limits (ip,failures,expires_at) VALUES ($1,$2,$3)
			ON CONFLICT (ip) DO UPDATE SET failures=excluded.failures, expires_at=excluded.expires_at`, ip, failures+1, expires)
		if err != nil {
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
		if failures+1 == adminFailureLimit {
			return adminBlocked(w, adminLockout)
		}
		return problem(401, "Administrator email or password is incorrect.")
	}

	cookie, err := s.createSession(ctx, tx, user.ID)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, "DELETE FROM simulator.admin_login_limits WHERE ip=$1", ip); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	http.SetCookie(w, cookie)
	writeJSON(w, 200, user)
	return nil
}

func adminBlocked(w http.ResponseWriter, wait time.Duration) error {
	w.Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(wait.Seconds()))))
	return problem(429, "Too many admin sign-in failures from this IP. Try again in 15 minutes.")
}
