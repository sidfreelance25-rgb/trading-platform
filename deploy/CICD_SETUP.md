# CI/CD setup (public or private repo)

This wires **GitHub Actions → restricted SSH → `/opt/trading-platform/shared/deploy/deploy.sh`**.

Works for:
- **Public** repos (HTTPS clone, no GitHub deploy key required)
- **Private** repos (read-only GitHub deploy key on the VPS)

## One-time VPS prep (already automated by `setup-cicd-keys.sh`)

On the VPS as root:

```bash
bash /opt/trading-platform/shared/deploy/setup-cicd-keys.sh
```

That script:
1. Creates a **GitHub read-only deploy key** at `/opt/trading-platform/shared/secrets/github_deploy_key`
2. Writes `/opt/trading-platform/shared/deploy.env` (SSH clone URL + key path)
3. Creates a **GitHub Actions → VPS** SSH key at `/opt/trading-platform/shared/secrets/github_actions_vps_key`
4. Installs a **forced-command** entry in `/root/.ssh/authorized_keys` so that key can only run `ci-deploy-wrapper.sh`

## GitHub UI steps (required — API tokens here cannot create these)

### A) Repo deploy key (needed when the repo is private; recommended even if public)

1. Open: `https://github.com/sidfreelance25-rgb/trading-platform/settings/keys`
2. **Add deploy key**
3. Title: `trading-platform-vps-readonly`
4. Key: output of  
   `ssh root@YOUR_VPS 'cat /opt/trading-platform/shared/secrets/github_deploy_key.pub'`
5. Leave **Allow write access** unchecked (read-only)
6. Save

### B) Actions secrets (required for auto-deploy on push)

1. Open: `https://github.com/sidfreelance25-rgb/trading-platform/settings/secrets/actions`
2. Create these repository secrets:

| Secret name | Value |
|---|---|
| `VPS_DEPLOY_HOST` | VPS public IP (or hostname) |
| `VPS_DEPLOY_USER` | `root` |
| `VPS_DEPLOY_SSH_KEY` | full private key from `cat /opt/trading-platform/shared/secrets/github_actions_vps_key` (include `BEGIN`/`END` lines) |

Do **not** commit private keys. Do **not** paste them into chat.

## What happens on push

1. Push (or merge) to `main` changes under `backend/`, `frontend/`, `deploy/`, or this workflow.
2. Workflow `.github/workflows/deploy.yml` SSHes to the VPS with the Actions key.
3. Forced command runs `deploy.sh`, which:
   - clones the branch (HTTPS if public, SSH deploy key if private/`deploy.env` set)
   - strips `.git`
   - builds with `/opt/trading-platform/tools`
   - migrates only the `trading_platform` DB
   - restarts **only** `trading-platform.service`

Manual run: GitHub → Actions → **Deploy to VPS** → Run workflow.

## Verify

```bash
# On VPS after a workflow run:
systemctl is-active trading-platform.service
curl -fsS http://127.0.0.1:3100/healthz
tail -n 50 /opt/trading-platform/shared/logs/deploy-*.log | tail -n 50
```

## Revoke later

See `DEPLOYMENT_CREDENTIALS.md` (C3 deploy key, C10 Actions SSH key, Actions secrets). Quick path:

1. Delete GitHub deploy key + Actions secrets
2. Remove the `github-actions-deploy` line from `/root/.ssh/authorized_keys`
3. `rm -f /opt/trading-platform/shared/secrets/github_actions_vps_key*`
4. Optionally disable `.github/workflows/deploy.yml`
