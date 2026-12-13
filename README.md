# PaySplit

**PaySplit** is a full-stack Nigerian salary automation platform that routes incoming paychecks into goal-based **Savings Wallets** and external bank **Beneficiaries** using user-defined fixed-amount and percentage split rules, backed by integer kobo math, an immutable double-entry PostgreSQL ledger, Dojah Sandbox KYC, HePaid Sandbox virtual collection accounts/payouts, and ZeptoMail SMTP notifications.

---

## Monorepo Layout

```text
paysplit/
├── api/               # Vercel Serverless entry forwarding /api/* to @paysplit/api
├── packages/shared/   # @paysplit/shared — integer kobo math, split allocation engine, Zod schemas
├── apps/api/          # @paysplit/api — Express + TypeScript + Drizzle ORM (PostgreSQL) + Pino + Cron
├── apps/web/          # @paysplit/web — React 19 + Vite + Tailwind CSS + TanStack Query + Recharts
├── e2e/               # Playwright end-to-end tests
├── docker-compose.yml # Local PostgreSQL 16 (port 5433, provisions `paysplit` and `paysplit_test`)
├── vercel.json        # All-in-one Vercel deployment + SPA rewrites + Cron config
├── SPEC.md            # Complete system specification
├── PLAN.md            # 24-milestone execution & commit plan
└── ARCHITECTURE_AND_TOOL_CHOICES.md
```

---

## Quick Start

### 1. Prerequisites
- Node.js `>= 22` (`corepack` enabled for `pnpm`)
- Docker Desktop (for local PostgreSQL 16) or a managed Postgres database (Neon / Supabase)

### 2. Environment Setup
Copy `.env.example` to `.env` and populate your sandbox credentials (**never commit `.env`**):

```bash
cp .env.example .env
```

Key Dojah Sandbox credentials (from Dojah Dashboard → **Sandbox mode → Developers → Configuration → My Apps**):
```env
DOJAH_BASE_URL=https://sandbox.dojah.io
DOJAH_APP_ID=your_sandbox_app_id
DOJAH_PUBLIC_KEY=your_sandbox_public_key
DOJAH_SECRET_KEY=your_sandbox_secret_key
```

### 3. Start PostgreSQL 16 & Run Migrations
```bash
docker compose up -d postgres
corepack pnpm install
corepack pnpm --filter @paysplit/shared build
corepack pnpm db:migrate
```

### 4. Deploy to Vercel (1-Click Neon / Supabase Postgres)
1. Push to GitHub and import the repository in **Vercel**.
2. In your Vercel project, click **Storage → Create Database → Neon Postgres** (or **Supabase**) — `DATABASE_URL` / `POSTGRES_URL` is injected automatically.
3. Add the environment variables from `.env.example` (`DOJAH_*`, `HEPAID_*`, `SMTP_*`, `JWT_*`, `KYC_*`, `APP_URL`).
4. Deploy — `vercel.json` builds `apps/web` as static assets, mounts `apps/api` under `/api/*` on the same domain (so `SameSite=Strict` HttpOnly cookies work seamlessly), and auto-initializes the PostgreSQL schema on first boot.

### 4. Run Development Servers
```bash
corepack pnpm dev
```
- **API:** `http://localhost:4000` (health check: `GET /api/v1/health`)
- **Web App:** `http://localhost:5173`

---

## Dojah Sandbox Testing Reference

- **Base URL:** `https://sandbox.dojah.io`
- **Auth Headers:** `AppId: <DOJAH_APP_ID>` and `Authorization: <DOJAH_SECRET_KEY>` *(raw secret key — no `Bearer` prefix)*
- **Official Sandbox Test Values:**
  - Test NIN: `70123456789`
  - Test BVN: `22222222222`
- **PII Protection:** Raw NIN/BVN strings are encrypted at rest with **AES-256-GCM** (`KYC_ENCRYPTION_KEY`), HMAC-SHA256 hashed for duplicate checks, and masked (`701*****789`, `222*****222`) in API responses and logs.
- **KYC Gate:** Unverified users can create wallets, beneficiaries, and split rules, but `POST /api/v1/split-runs/execute`, `POST /api/v1/split-runs/:id/retry`, and `POST /api/v1/beneficiaries/:id/payout` return **`403 KYC_NOT_VERIFIED`** until `user.kycStatus === "VERIFIED"`.

---

## Verification & Test Commands

```bash
# Build all workspaces
corepack pnpm build

# Typecheck all workspaces
corepack pnpm typecheck

# Lint entire monorepo
corepack pnpm lint

# Run all unit, MySQL integration, and frontend RTL/MSW component tests
corepack pnpm test

# Run Playwright E2E suite (ensure Playwright browsers are installed via `pnpm exec playwright install chromium`)
corepack pnpm test:e2e
```
