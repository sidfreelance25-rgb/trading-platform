# Isolated VPS deployment (AAPanel-safe)

## Goals

- Run `trading-platform` beside existing Laravel sites managed by AAPanel.
- Never modify `/www/wwwroot`, Apache/Nginx AAPanel vhosts, MariaDB data, Redis, or AAPanel itself.
- Use a dedicated directory, OS user, PostgreSQL database, systemd unit, and TCP port.

## Layout

| Path | Purpose |
|---|---|
| `/opt/trading-platform/current` | Symlink to active release |
| `/opt/trading-platform/releases/<timestamp>` | Immutable-ish built releases (`bin/`, `frontend/dist/`) |
| `/opt/trading-platform/shared/.env` | Runtime secrets/config (mode `600`) |
| `/opt/trading-platform/shared/logs` | Deploy logs |
| `/opt/trading-platform/tools` | Private Node/Go/pnpm toolchains |
| `/etc/systemd/system/trading-platform.service` | Process manager for this app only |

- **User:** `trading` (`nologin`)
- **Port:** `3100` (`HTTP_ADDR=0.0.0.0:3100`)
- **DB:** PostgreSQL `trading_platform` on `127.0.0.1:5432` (not MariaDB)

## One-time bootstrap

As root on the VPS (after copying `deploy/` into place):

```bash
bash /opt/trading-platform/current/deploy/bootstrap_vps.sh
# or from a checkout of deploy scripts:
bash deploy/bootstrap_vps.sh
```

Then either upload an initial release or run `deploy/deploy.sh`.

## Updates

Prefer the persistent copy (survives release rotation):

```bash
sudo APP_ROOT=/opt/trading-platform BRANCH=main bash /opt/trading-platform/shared/deploy/deploy.sh
# convenience symlink also provided:
# sudo bash /opt/trading-platform/deploy/deploy.sh
```

The script clones the branch into a disposable staging tree, **deletes `.git`**, builds frontend + Go binaries with `/opt/trading-platform/tools`, migrates **this** database, atomically switches `current`, and restarts **only** `trading-platform.service`.

### CI/CD sketch (GitHub Actions)

1. Workflow on `main` (or `workflow_dispatch`) SSHes to the VPS as a limited key.
2. Runs `sudo /opt/trading-platform/current/deploy/deploy.sh` (or a wrapper).
3. Store the SSH private key in GitHub Actions secrets (`VPS_DEPLOY_SSH_KEY`). Do not echo it.
4. Prefer a dedicated Linux user with passwordless sudo **only** for:
   - `/opt/trading-platform/current/deploy/deploy.sh`
   - `systemctl restart trading-platform.service`
5. Webhook alternative: a tiny localhost listener owned by `trading` that triggers `deploy.sh` after verifying a shared HMAC secret; never expose the webhook publicly without auth.

## Temporary access (no domain yet)

**Recommended now:** `http://<VPS_PUBLIC_IP>:3100`

Other options:

| Option | Pros | Cons | Notes |
|---|---|---|---|
| IP + port `3100` | Simple, isolated from AAPanel vhosts | No TLS; UFW rule required | Current setup |
| AAPanel site + reverse proxy to `127.0.0.1:3100` | Can add SSL via AAPanel later | Touches AAPanel/Apache config | Only when you are ready; do not auto-edit existing sites |
| Temporary tunnel (Cloudflare named tunnel) | HTTPS hostname without DNS at registrar | Extra daemon/account | Prefer named tunnel over quick tunnels for production |
| Subdomain of an existing site | Reuses known DNS | Must not overwrite Laravel docroots | Create a **new** AAPanel site pointing at proxy, never into another app’s directory |

### Connecting a permanent domain later

1. Create DNS `A` (and optional `AAAA`) records for e.g. `trade.example.com` → VPS public IP.
2. In AAPanel, create a **new** site for that domain (empty/default docroot is fine).
3. Add a reverse proxy / Apache vhost ProxyPass to `http://127.0.0.1:3100` with WebSocket upgrade support (`proxy_wstunnel` already available on this host).
4. Issue Let’s Encrypt certificate in AAPanel for the new site only.
5. Set `SECURE_COOKIES=1` in `/opt/trading-platform/shared/.env` and restart `trading-platform.service`.
6. Optionally bind the app to `127.0.0.1:3100` only and remove the public UFW rule for `3100`.

## Rollback

Releases are kept under `releases/`. Point `current` back and restart:

```bash
sudo ln -sfn /opt/trading-platform/releases/<previous> /opt/trading-platform/current
sudo systemctl restart trading-platform.service
```

`deploy.sh` also attempts automatic rollback if the service is unhealthy after a restart.

## Safety constraints

- Do not run `docker` on this host without a separate plan (iptables interaction with UFW/AAPanel).
- Do not change global Node/PHP/Apache packages for this app; use `/opt/trading-platform/tools`.
- Do not restart `httpd`, `mysqld`, `redis`, or `btpanel` as part of this deploy.
- See `DEPLOYMENT_CREDENTIALS.md` for credential inventory and revocation.
