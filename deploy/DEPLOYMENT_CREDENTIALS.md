# Deployment credentials inventory

This file records **every external account, credential type, permission, and personal identifier** used for the isolated VPS deployment of `trading-platform`. It intentionally **does not** contain secret values.

Last reviewed: 2026-12-01

## Principle

Minimize personal information on the VPS. Prefer public HTTPS clone, dedicated service account files under `/opt/trading-platform`, and no copy of local `.git`, GitHub account profiles, personal email, or developer SSH keys onto the server.

## Inventory

| ID | Resource | Type | Where configured | Why needed | Permissions / scope | Personal identifiers involved | Secret stored on VPS? | Revoke / remove |
|---|---|---|---|---|---|---|---|---|
| C1 | VPS SSH (operator) | SSH private key held by Cloud Agent / operator workstation | Operator side only (`VPS_SSH_KEY` secret / local agent). **Not copied into the app tree.** | Initial bootstrap and verification | Root shell on VPS | VPS host IP; Linux user `root` | No (operator secret only) | Remove agent/workspace secret; rotate `~/.ssh/authorized_keys` on VPS; disable unused keys |
| C2 | GitHub repository `sidfreelance25-rgb/trading-platform` | Public HTTPS git clone (no token) | `/opt/trading-platform/shared/deploy/deploy.sh` uses `REPO_URL=https://github.com/sidfreelance25-rgb/trading-platform.git` | Pull source for rebuilds | Read-only public contents | GitHub org/user path in URL only | No | If repo becomes private, stop using anonymous HTTPS and switch to C3 |
| C3 | GitHub deploy key (optional, unused on first deploy) | SSH ed25519 key pair | Private key: `/opt/trading-platform/shared/secrets/github_deploy_key` (mode `600`, owner `trading`). Public key: GitHub → Repo → Settings → Deploy keys | Only if the repository is made private | **Read-only** deploy key, single repository | GitHub account that adds the key (owner/admin) | Private key yes (VPS); public key on GitHub | GitHub → Deploy keys → Delete; `rm -f /opt/trading-platform/shared/secrets/github_deploy_key*` |
| C4 | PostgreSQL role `trading_platform` | Database password | `/opt/trading-platform/shared/.env` (`DATABASE_URL`) and `/opt/trading-platform/shared/.db_password` (mode `600`) | App database auth on localhost | Login to DB `trading_platform` only; listens on `127.0.0.1` | None | Yes | `sudo -u postgres psql` → `ALTER ROLE ... PASSWORD`; update `.env`; or `DROP DATABASE/ROLE` after uninstall |
| C5 | Linux user `trading` | System account | `/etc/passwd`, home `/opt/trading-platform` | Run app with least privilege | No login shell (`nologin`); owns `/opt/trading-platform` | Username `trading` only | No password set | `systemctl disable --now trading-platform`; `userdel trading`; remove `/opt/trading-platform` |
| C6 | systemd unit `trading-platform.service` | Service unit | `/etc/systemd/system/trading-platform.service` | Process supervision for this app only | Starts `/opt/trading-platform/current/bin/api` as `trading` | None | No | `systemctl disable --now trading-platform`; `rm` unit; `daemon-reload` |
| C7 | UFW rule TCP/`3100` | Firewall allow | `ufw status` comment `trading-platform temporary` | Temporary public access via `http://VPS_IP:3100` | Inbound TCP 3100 from anywhere (temporary) | VPS public IP | No | `ufw delete allow 3100/tcp` after domain/HTTPS or when access no longer needed |
| C8 | Node.js / Go / pnpm toolchains | Vendor binaries under app tree | `/opt/trading-platform/tools/{node,go,pnpm}` | Build on server without changing system Node/Go used by other software | Local to `/opt` only | Download URLs from nodejs.org / go.dev | No | `rm -rf /opt/trading-platform/tools` |
| C9 | Cloudflare / localtunnel (Cloud Agent preview only) | Temporary tunnel during agent testing | Agent VM only, **not** on VPS | Local preview before VPS deploy | Public ephemeral URL | None required | No | Stop tunnel processes on agent; URLs expire |

## Explicitly NOT placed on the VPS

- Local workstation `.git` directory / commit history
- Personal Git `user.name` / `user.email`
- GitHub personal access tokens (classic or fine-grained), unless C3 is later required
- Cloud Agent SSH private key material inside `/opt/trading-platform`
- AAPanel credentials
- Existing Laravel `.env` files or MariaDB credentials
- Redis password

## If GitHub authentication becomes required later

1. Generate on the VPS as user `trading`:
   ```bash
   sudo -u trading ssh-keygen -t ed25519 -N '' -f /opt/trading-platform/shared/secrets/github_deploy_key -C 'trading-platform-deploy-readonly'
   ```
2. Add **only the `.pub` file** as a GitHub **read-only** deploy key on this repository.
3. Set in the deploy environment (not in git):
   ```bash
   export DEPLOY_SSH_KEY=/opt/trading-platform/shared/secrets/github_deploy_key
   export REPO_URL=git@github.com:sidfreelance25-rgb/trading-platform.git
   ```
4. Record the GitHub username that added the key in this table (still omit secret material).
5. Prefer a deploy key over a personal PAT. If a PAT is unavoidable, use a fine-grained token with **Contents: Read** on this repo only, store it in `/opt/trading-platform/shared/secrets/github_token` mode `600`, and never echo it in scripts or CI logs.

## Transition to direct SSH-based development (revoke checklist)

When you manage the VPS yourself over SSH and no longer need agent/deploy automation:

1. **Revoke GitHub access**
   - Delete deploy key C3 if present.
   - Delete any fine-grained PAT created for deploys.
   - Confirm GitHub → Settings → SSH and GPG keys / Deploy keys / PATs.
2. **Remove temporary network exposure**
   - `ufw delete allow 3100/tcp` (C7) after a domain + TLS reverse proxy exists, or if the app is stopped.
3. **Rotate database secret**
   - Alter PostgreSQL role password (C4); update `/opt/trading-platform/shared/.env`.
4. **Remove agent/operator traces**
   - Remove Cloud Agent public keys from `/root/.ssh/authorized_keys` that you no longer use (C1).
   - Do not leave personal email in git config on the server (`git config --global --list` should be empty for deploy user).
5. **Optional full uninstall**
   ```bash
   systemctl disable --now trading-platform.service
   rm -f /etc/systemd/system/trading-platform.service
   systemctl daemon-reload
   # WARNING: destroys this app's DB only
   sudo -u postgres dropdb trading_platform || true
   sudo -u postgres dropuser trading_platform || true
   userdel trading || true
   rm -rf /opt/trading-platform
   ufw delete allow 3100/tcp || true
   ```
6. **Leave AAPanel / Laravel untouched** — never run uninstall commands against `/www/wwwroot` or AAPanel services as part of this cleanup.
