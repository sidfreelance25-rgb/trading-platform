# Trading Platform

An original digital options platform. The product target lets eligible customers fund a real-money wallet, place fixed-expiry contracts against licensed reference prices, and withdraw available funds.

The current checkout includes an original synthetic OTC price engine, virtual balances, timed predictions, settlement, and market administration. The landing page opens a guest trading workspace with 10,000 virtual units. Nine OTC currency pairs use generated prices. Real-money funding, identity verification, licensed quotes, and live contracts are separate product work.

- [Backend API inventory and real-money contracts](BACKEND.md)
- [Frontend page inventory and implementation plan](FRONTEND.md)
- [Development and production delivery phases](IMPLEMENTATION_PLAN.md)
- [Local setup](ENVIRONMENT_SETUP.md)

## Run the current build

Use Node.js 24, the pnpm version in `frontend/package.json`, the Go toolchain in `backend/go.mod`, and Docker Compose v2. From the repository root:

```bash
./scripts/bootstrap.sh
./scripts/serve.sh
```

The app, API, and WebSockets share port 3000 by default. Run `./scripts/dev.sh` for Vite hot reload and `./scripts/check.sh` for Go tests, Go vet, and the frontend production build. Database and browser integration checks are under [Validation and recovery](IMPLEMENTATION_PLAN.md#validation-and-recovery).
