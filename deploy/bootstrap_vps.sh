#!/usr/bin/env bash
# One-time isolated bootstrap for trading-platform on an AAPanel VPS.
# Safe defaults: no changes under /www/wwwroot, no Apache/Nginx vhost edits,
# no MariaDB/Redis/AAPanel restarts. Creates a dedicated OS user, local
# PostgreSQL database (localhost only), /opt tree, systemd unit, and UFW rule.
set -euo pipefail

APP_ROOT="${APP_ROOT:-/opt/trading-platform}"
APP_USER="${APP_USER:-trading}"
APP_PORT="${APP_PORT:-3100}"
PG_PORT="${PG_PORT:-5432}"
DB_NAME="${DB_NAME:-trading_platform}"
DB_USER="${DB_USER:-trading_platform}"
SERVICE_NAME="trading-platform.service"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ "$(id -un)" != "root" ]]; then
  echo "run as root" >&2
  exit 1
fi

echo "[bootstrap] creating dedicated user ${APP_USER}"
if ! id "$APP_USER" >/dev/null 2>&1; then
  useradd --system --home-dir "$APP_ROOT" --create-home --shell /usr/sbin/nologin "$APP_USER"
fi

echo "[bootstrap] ensuring postgresql + curl are installed (does not touch MariaDB)"
export DEBIAN_FRONTEND=noninteractive
if ! command -v psql >/dev/null 2>&1; then
  apt-get update -qq
  apt-get install -y postgresql postgresql-contrib
fi
apt-get install -y curl ca-certificates xz-utils tar openssl >/dev/null

systemctl enable --now postgresql >/dev/null

PG_CONF="$(ls /etc/postgresql/*/main/postgresql.conf 2>/dev/null | head -1 || true)"
PG_HBA="$(ls /etc/postgresql/*/main/pg_hba.conf 2>/dev/null | head -1 || true)"
if [[ -n "$PG_CONF" ]]; then
  if grep -qE "^#?listen_addresses\s*=" "$PG_CONF"; then
    sed -i "s/^#\?listen_addresses\s*=.*/listen_addresses = '127.0.0.1'/" "$PG_CONF"
  else
    echo "listen_addresses = '127.0.0.1'" >>"$PG_CONF"
  fi
fi
if [[ -n "$PG_HBA" ]] && ! grep -q "trading_platform local access" "$PG_HBA"; then
  printf '%s\n' "# trading_platform local access" \
    "host    ${DB_NAME}    ${DB_USER}    127.0.0.1/32    scram-sha-256" >>"$PG_HBA"
fi
# Reload only PostgreSQL (not Apache/MariaDB).
systemctl reload postgresql 2>/dev/null || systemctl restart postgresql

mkdir -p "${APP_ROOT}/shared/logs" "${APP_ROOT}/releases" "${APP_ROOT}/tools" "${APP_ROOT}/shared/secrets"
DB_PASS_FILE="${APP_ROOT}/shared/.db_password"
if [[ ! -f "$DB_PASS_FILE" ]]; then
  openssl rand -base64 32 | tr -d '\n' >"$DB_PASS_FILE"
fi
chmod 600 "$DB_PASS_FILE"
DB_PASS="$(cat "$DB_PASS_FILE")"

echo "[bootstrap] creating isolated PostgreSQL role/database"
# Use psql variables to avoid shell-quoting issues with the password.
sudo -u postgres psql -v ON_ERROR_STOP=1 -v dbuser="$DB_USER" -v dbpass="$DB_PASS" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'dbuser', :'dbpass')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'dbuser')\gexec
SELECT format('ALTER ROLE %I WITH LOGIN PASSWORD %L', :'dbuser', :'dbpass')
WHERE EXISTS (SELECT FROM pg_roles WHERE rolname = :'dbuser')\gexec
SQL
if ! sudo -u postgres psql -Atc "SELECT 1 FROM pg_database WHERE datname='${DB_NAME}'" | grep -q 1; then
  sudo -u postgres createdb -O "$DB_USER" "$DB_NAME"
fi

ENV_FILE="${APP_ROOT}/shared/.env"
# URL-encode password for DATABASE_URL using python for correctness.
DB_URL="$(DB_USER="$DB_USER" DB_PASS="$DB_PASS" DB_NAME="$DB_NAME" PG_PORT="$PG_PORT" python3 - <<'PY'
import os, urllib.parse
user=os.environ["DB_USER"]
pw=urllib.parse.quote_plus(os.environ["DB_PASS"])
db=os.environ["DB_NAME"]
port=os.environ["PG_PORT"]
print(f"postgres://{user}:{pw}@127.0.0.1:{port}/{db}?sslmode=disable")
PY
)"
cat >"$ENV_FILE" <<EOF
DATABASE_URL=${DB_URL}
HTTP_ADDR=0.0.0.0:${APP_PORT}
STATIC_DIR=${APP_ROOT}/current/frontend/dist
# SECURE_COOKIES=1  # enable after HTTPS is terminated in front of this app
# TRUSTED_PROXY_CIDRS=127.0.0.1/32
EOF
chmod 600 "$ENV_FILE" "$DB_PASS_FILE"

echo "[bootstrap] installing Node 24 + Go under ${APP_ROOT}/tools (not system-wide)"
NODE_VERSION="v24.23.0"
GO_VERSION="1.26.11"
arch="$(uname -m)"
case "$arch" in
  x86_64) node_arch=x64; go_arch=amd64 ;;
  aarch64) node_arch=arm64; go_arch=arm64 ;;
  *) echo "unsupported arch: $arch" >&2; exit 1 ;;
esac

if [[ ! -x "${APP_ROOT}/tools/node/bin/node" ]]; then
  curl -fsSL "https://nodejs.org/dist/${NODE_VERSION}/node-${NODE_VERSION}-linux-${node_arch}.tar.xz" -o /tmp/node-tp.tar.xz
  rm -rf "${APP_ROOT}/tools/node"
  mkdir -p "${APP_ROOT}/tools/node"
  tar -xJf /tmp/node-tp.tar.xz -C "${APP_ROOT}/tools/node" --strip-components=1
  rm -f /tmp/node-tp.tar.xz
fi
if [[ ! -x "${APP_ROOT}/tools/go/bin/go" ]]; then
  curl -fsSL "https://go.dev/dl/go${GO_VERSION}.linux-${go_arch}.tar.gz" -o /tmp/go-tp.tar.gz
  rm -rf "${APP_ROOT}/tools/go"
  tar -xzf /tmp/go-tp.tar.gz -C "${APP_ROOT}/tools"
  # Official tarball extracts to tools/go/
  rm -f /tmp/go-tp.tar.gz
fi
export PATH="${APP_ROOT}/tools/node/bin:${APP_ROOT}/tools/go/bin:${PATH}"
mkdir -p "${APP_ROOT}/tools/pnpm/home"
corepack enable >/dev/null 2>&1 || true
corepack prepare pnpm@11.25.0 --activate >/dev/null 2>&1 || "${APP_ROOT}/tools/node/bin/npm" install -g pnpm@11.25.0

UNIT_SRC="${SCRIPT_DIR}/trading-platform.service"
if [[ ! -f "$UNIT_SRC" && -f "${APP_ROOT}/current/deploy/trading-platform.service" ]]; then
  UNIT_SRC="${APP_ROOT}/current/deploy/trading-platform.service"
fi
echo "[bootstrap] installing systemd unit from ${UNIT_SRC}"
install -m 0644 "$UNIT_SRC" "/etc/systemd/system/${SERVICE_NAME}"
systemctl daemon-reload
systemctl enable "$SERVICE_NAME" >/dev/null

echo "[bootstrap] opening UFW ${APP_PORT}/tcp for temporary IP access (reversible)"
if command -v ufw >/dev/null 2>&1; then
  if ! ufw status | grep -qE "(^|. )${APP_PORT}/tcp"; then
    ufw allow "${APP_PORT}/tcp" comment "trading-platform temporary"
  fi
fi

chown -R "${APP_USER}:${APP_USER}" "$APP_ROOT"
echo "[bootstrap] complete — start the unit after an initial release exists at ${APP_ROOT}/current"
