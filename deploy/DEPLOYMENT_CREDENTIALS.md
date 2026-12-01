# Deployment credentials inventory

This file records **every external account, credential type, permission, and personal identifier** used for the isolated VPS deployment of `trading-platform`. It intentionally **does not** contain secret values.

Last reviewed: 2026-12-01

## Principle

Minimize personal information on the VPS. Prefer public HTTPS clone, dedicated service account files under `/opt/trading-platform`, and no copy of local `.git`, GitHub account profiles, personal email, or developer SSH keys onto the server.

## Inventory

| ID | Resource | Type | Where configured | Why needed | Permissions / scope | Personal identifiers involved | Secret stored on VPS? | Revoke / remove |
|---|---|---|---|---|---|---|---|---|
| C1 | VPS SSH (operator) | SSH private key held by Cloud Agent / operator workstation | Operator side only (`VPS_SSH_KEY` secret / local agent). **Not copied into the app tree.** | Initial bootstrap and verification | Root shell on VPS | VPS host IP; Linux user `root` | No (operator secret only) | Remove agent/workspace secret; rotate `~/.ssh/authorized_keys` on VPS; disable unused keys |
| C2 | GitHub repository `sidfreelance25-rgb/trading-platform` | Git clone source | `/opt/trading-platform/shared/deploy.env` (`REPO_URL`) + `deploy.sh` | Pull source for rebuilds | Contents read | GitHub org/user path in URL only | No | Switch `REPO_URL`/auth mode; see C3 |
| C3 | GitHub deploy key | SSH ed25519 key pair | Private: `/opt/trading-platform/shared/secrets/github_deploy_key`. Public: GitHub → Settings → Deploy keys. Created by `setup-cicd-keys.sh` | Clone when repo is private (also works if public) | **Read-only**, this repo only | GitHub account that adds the key | Private key yes (VPS) | Delete deploy key in GitHub; `rm -f .../github_deploy_key*` |
| C4 | PostgreSQL role `trading_platform` | Database password | `/opt/trading-platform/shared/.env` (`DATABASE_URL`) and `/opt/trading-platform/shared/.db_password` (mode `600`) | App database auth on localhost | Login to DB `trading_platform` only; listens on `127.0.0.1` | None | Yes | `sudo -u postgres psql` → `ALTER ROLE ... PASSWORD`; update `.env`; or `DROP DATABASE/ROLE` after uninstall |
| C5 | Linux user `trading` | System account | `/etc/passwd`, home `/opt/trading-platform` | Run app with least privilege | No login shell (`nologin`); owns `/opt/trading-platform` | Username `trading` only | No password set | `systemctl disable --now trading-platform`; `userdel trading`; remove `/opt/trading-platform` |
| C6 | systemd unit `trading-platform.service` | Service unit | `/etc/systemd/system/trading-platform.service` | Process supervision for this app only | Starts `/opt/trading-platform/current/bin/api` as `trading` | None | No | `systemctl disable --now trading-platform`; `rm` unit; `daemon-reload` |
| C7 | UFW rule TCP/`3100` | Firewall allow | `ufw status` comment `trading-platform temporary` | Temporary public access via `http://VPS_IP:3100` | Inbound TCP 3100 from anywhere (temporary) | VPS public IP | No | `ufw delete allow 3100/tcp` after domain/HTTPS or when access no longer needed |
| C8 | Node.js / Go / pnpm toolchains | Vendor binaries under app tree | `/opt/trading-platform/tools/{node,go,pnpm}` | Build on server without changing system Node/Go used by other software | Local to `/opt` only | Download URLs from nodejs.org / go.dev | No | `rm -rf /opt/trading-platform/tools` |
| C9 | Cloudflare / localtunnel (Cloud Agent preview only) | Temporary tunnel during agent testing | Agent VM only, **not** on VPS | Local preview before VPS deploy | Public ephemeral URL | None required | No | Stop tunnel processes on agent; URLs expire |
| C10 | GitHub Actions → VPS SSH key | SSH ed25519 key pair | Private: `/opt/trading-platform/shared/secrets/github_actions_vps_key` (also stored as Actions secret `VPS_DEPLOY_SSH_KEY`). Public forced-command line in `/root/.ssh/authorized_keys` | Allow Actions to trigger `deploy.sh` only | Forced command `ci-deploy-wrapper.sh`; no pty/port forward | None beyond VPS host | Private key on VPS + in Actions secrets | Delete Actions secrets; remove `github-actions-trading-platform-deploy` line from `authorized_keys`; `rm -f .../github_actions_vps_key*` |
| C11 | GitHub Actions secrets | `VPS_DEPLOY_HOST`, `VPS_DEPLOY_USER`, `VPS_DEPLOY_SSH_KEY` | Repo → Settings → Secrets and variables → Actions | Workflow `.github/workflows/deploy.yml` SSH target | Repo Actions only | Host IP / `root` username | Values in GitHub only (plus C10 private key copy on VPS) | Delete the three secrets; disable workflow |

## Explicitly NOT placed on the VPS

- Local workstation `.git` directory / commit history
- Personal Git `user.name` / `user.email`
- GitHub personal access tokens (classic or fine-grained), unless C3 is later required
- Cloud Agent SSH private key material inside `/opt/trading-platform`
- AAPanel credentials
- Existing Laravel `.env` files or MariaDB credentials
- Redis password

## Private-repo + CI/CD auth

Run on the VPS (creates C3 + C10 and `deploy.env`):

```bash
bash /opt/trading-platform/shared/deploy/setup-cicd-keys.sh
```

Then complete the GitHub UI steps in `CICD_SETUP.md` (add read-only deploy key + Actions secrets). Prefer deploy keys over personal PATs.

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
