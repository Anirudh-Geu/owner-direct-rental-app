# Rental Marketplace Foundation

Production-oriented Phase 1 monorepo for the temporarily codenamed owner-direct rental marketplace. The public brand and identifiers are deployment configuration, not source constants.

## Prerequisites

- Node.js 24 LTS-compatible runtime and Corepack/pnpm 10.28.1
- Docker Desktop (Windows/macOS) or Docker Engine with Compose (Linux)
- Git

On Windows, use PowerShell or Windows Terminal (WSL 2 is recommended). Commands below work in PowerShell except `cp`; create each `.env` by copying it in Explorer or with `Copy-Item`.

## Local setup

```sh
corepack enable
pnpm install
cp .env.example .env
cp apps/api/.env.example apps/api/.env
cp apps/mobile/.env.example apps/mobile/.env
docker compose -f infra/docker-compose.yml up -d
pnpm dev
```

Use synthetic data only in local/dev. The API is at `http://localhost:3000/api/v1`; admin at `http://localhost:5173`; public web at `http://localhost:5174`. Expo prints mobile launch options. Development auth accepts deliberately formatted `dev:<user-id>:<role>` bearer tokens only when explicitly enabled outside production. It cannot initialize in production.

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Run workspace development servers |
| `pnpm lint` | Lint all source |
| `pnpm typecheck` | Strict TypeScript checks |
| `pnpm test` | Unit and API smoke tests |
| `pnpm build` | Build API, web apps, packages, and Expo web export |
| `pnpm --filter @rental/mobile validate` | Run Expo Doctor |
| `pnpm format:check` | Check formatting |
| `pnpm security:audit` | Dependency audit |

## Environment and credentials

All variable names and safe local examples are in root/app `.env.example` files. Never commit `.env` files. Firebase production auth requires a project ID and server-side service identity (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`). Listing media requires Cloudinary configuration in staging/production. Local development without Cloudinary uses the API's signed local media adapter and stores files under `MEDIA_LOCAL_STORAGE_DIR`; physical Android testing must set `EXPO_PUBLIC_API_BASE_URL` to a LAN-reachable API URL instead of `localhost`. Phase 4 discovery uses existing approximate listing coordinates and does not require a native map SDK key; future native maps, autocomplete, geocoding, directions, analytics, Sentry, and saved-search alert delivery still require provider configuration. Support/grievance contacts, public URLs, package IDs, app name, and provider budgets must be supplied per environment.

## Scope

Phase 1 contains infrastructure and shells only. It intentionally does not contain listings, document upload, ownership verification, production authentication UI, moderation operations, public forms, payments, or other Phase 2/product workflows. Public legal copy is provisional and must be reviewed before publication.
