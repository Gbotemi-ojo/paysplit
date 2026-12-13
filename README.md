# PaySplit

**PaySplit** is a full-stack Nigerian salary automation platform that routes incoming paychecks into goal-based **Savings Wallets** and external bank **Beneficiaries** using user-defined fixed-amount and percentage split rules — backed by integer kobo math, an immutable double-entry PostgreSQL ledger, **Dojah Sandbox KYC**, **HePaid Sandbox** virtual collection accounts & payouts, and **ZeptoMail SMTP** transactional emails.

---

## Live Deployment & Repository

| Deliverable | Link |
| :--- | :--- |
| **Live Web App (Vercel Free Tier)** | https://paysplit-three-sandy.vercel.app |
| **Live API Health Endpoint** | https://paysplit-three-sandy.vercel.app/api/v1/health |
| **Source Code Repository** | https://github.com/Gbotemi-ojo/paysplit |
| **System Spec & Deep-Dive Writeup** | [SPEC.md](./SPEC.md) • [PLAN.md](./PLAN.md) • [ARCHITECTURE_AND_TOOL_CHOICES.md](./ARCHITECTURE_AND_TOOL_CHOICES.md) |

> **Note:** Make sure the GitHub repository visibility is set to **Public** under **GitHub → Settings → Danger Zone → Change repository visibility** before sharing for review.

---

## Overview of Our Approach

PaySplit concentrates engineering rigor on the hard fintech guarantees so money correctness, security, and external integrations cannot drift:

1. **Integer-Only Money Math (Kobo / Minor Units):** Every amount is stored in PostgreSQL as `BIGINT` kobo (`₦1.00 = 100 kobo`) — never `FLOAT` or `DOUBLE`. Shared allocation logic in `@paysplit/shared` parses Naira strings without IEEE 754 precision loss, computes percentages in integer basis points (`100 bps = 1%`) with `BigInt` floor division, rejects active rules exceeding `100%` or incoming funds, and guarantees `SUM(leg_amounts) + remainder === incoming_amount` (with leftover/rounding kobo retained in the user's primary `COLLECTION` wallet).
2. **Immutable Double-Entry Ledger & Deadlock-Free Concurrency:** Every balance change executes inside a PostgreSQL ACID transaction (`db.transaction`) locking all of the user's wallets in deterministic primary-key order (`ORDER BY id ASC FOR UPDATE`) to serialize concurrent split requests without double-spend or deadlocks, while appending immutable `DEBIT` / `CREDIT` rows with `balance_before`, `balance_after`, and unique `reference`.
3. **Strict Idempotency & Partial-Failure Recovery:** Inbound HePaid webhooks verify `HePaid-Signature: t=...,v1=...` (HMAC-SHA256 over raw request bytes) and deduplicate on `(provider, event_reference)`. Outbound split runs and beneficiary legs carry deterministic idempotency keys (`split_run:{runId}:rule:{ruleId}`). If one leg of a multi-leg split fails, its reserved funds are refunded atomically to the collection wallet, the run is marked `PARTIAL_FAILURE`, and retrying re-executes **only** `FAILED` legs without ever double-paying `SUCCEEDED` legs.
4. **Defense-in-Depth Auth, Mandatory Email OTP & KYC Gating:** Passwords use Argon2id; sessions use `HttpOnly`, `SameSite=Strict` JWT cookies with DB-backed refresh token rotation; Nigerian mobile numbers are validated and normalized to `+234XXXXXXXXXX`; signup requires unskippable 6-digit Email OTP verification via ZeptoMail SMTP; raw NIN/BVN numbers are encrypted at rest with **AES-256-GCM** + HMAC lookup hashes + masked display (`701*****789`, `222*****222`); and backend `requireVerifiedKyc` middleware enforces `403 KYC_NOT_VERIFIED` on every split execution, retry, and payout until Dojah KYC passes.
5. **Provider-Agnostic Ports & Adapters:** Core split engine, ledger, and scheduler depend only on clean `KycProvider` and `PaymentProvider` interfaces, isolating Dojah, HePaid (with Paystack fallback), and ZeptoMail cleanly behind swappable adapters.

---

## Tool-Choice Writeup (Tools, Sandboxes, Platforms, Languages & Frameworks)

*(See [ARCHITECTURE_AND_TOOL_CHOICES.md](./ARCHITECTURE_AND_TOOL_CHOICES.md) for architecture diagrams and deeper trade-off notes.)*

| Category | Choice | Why We Chose It |
| :--- | :--- | :--- |
| **Language** | **TypeScript (strict mode)** across frontend, backend, and shared package | End-to-end compile-time safety across API DTOs, database rows, and integer kobo math; zero drift between frontend preview calculator and backend execution engine. |
| **Monorepo** | **`pnpm` Workspaces** (`packages/shared`, `apps/api`, `apps/web`) | Fast, disk-efficient linking that shares `@paysplit/shared` Zod validation schemas and `calculateSplitAllocation` identically between React and Express. |
| **Frontend** | **React 19 + Vite + Tailwind CSS v4 + Radix/shadcn primitives + TanStack Query + React Hook Form + Zod + Recharts** | Fast HMR and lightweight production bundle; TanStack Query handles cache invalidation across wallets/rules/runs cleanly; React Hook Form + shared Zod schemas enforce identical client/server validation; Recharts visualizes allocated vs. retained salary volume. |
| **Backend** | **Node.js 22 + Express + TypeScript + Zod + Pino + Helmet + `node-cron`** | Lightweight, transparent middleware pipeline with raw-body capture for exact HMAC webhook verification, structured JSON logging with automatic PII redaction (`nin`, `bvn`, `authorization`, `cookie`), and clean serverless portability to Vercel Functions. |
| **Database & ORM** | **PostgreSQL 16 (Neon Serverless Free Tier) + Drizzle ORM (`pg`)** | PostgreSQL offers rock-solid ACID transactions, `SELECT ... FOR UPDATE` row locking, native `BIGINT` + `JSONB` + `ENUM` types, and 1-click free-tier integration with Vercel via Neon. Drizzle ORM provides zero-overhead, type-safe SQL close to the metal. |
| **Auth & Cryptography** | **Argon2id + JWT (`HttpOnly`, `SameSite=Strict` cookies) + Node `crypto` AES-256-GCM** | Argon2id resists GPU brute-forcing; `HttpOnly` cookies protect tokens from XSS; authenticated AES-256-GCM encrypts raw NIN/BVN at rest while keeping masked values safe for UI/audit logs. |
| **KYC Sandbox** | **Dojah Sandbox** (`https://sandbox.dojah.io`) | Direct Nigerian NIN, BVN, selfie match, and standalone ML liveness endpoints with free deterministic test identities (`70123456789`, `22222222222`) and EasyOnboard widget support. |
| **Payments Sandbox** | **HePaid Sandbox** (`v1` API, Monnify-backed Wema virtual accounts) + Paystack fallback adapter | Provides real test-mode Nigerian virtual collection accounts, 374 live Nigerian banks, name enquiry, idempotent transfers (`Idempotency-Key`), and timestamped HMAC-SHA256 webhooks (`HePaid-Signature`). |
| **Email Delivery** | **ZeptoMail SMTP + Nodemailer** (`smtp.zeptomail.com:465` SSL) | Reliable transactional SMTP for 6-digit signup OTPs, password resets, pay-in alerts, KYC status changes, and split receipts, with safe local `jsonTransport` capture in automated tests. |
| **Hosting Platform** | **Vercel (Free Hobby) + Neon PostgreSQL (Free `free_v3`)** | Serves the React SPA and Express API (`api/index.mjs`) under a **single origin**, eliminating cross-site `SameSite=Strict` cookie issues, while Vercel Cron triggers scheduled pay cycles (`/api/v1/cron/pay-cycles`). |
| **Testing** | **Vitest + Supertest (real PostgreSQL 16) + React Testing Library + MSW + Playwright** | Covers pure kobo math invariants, real PostgreSQL `FOR UPDATE` concurrency & partial-failure retries, all React UI flows/edge cases, and full browser E2E journeys. |

---

## Monorepo Layout

```text
paysplit/
├── api/               # Native ESM Vercel Serverless entry forwarding /api/* to @paysplit/api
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

## Local Setup & How to Run

### 1. Prerequisites
- Node.js `>= 22` (`corepack` enabled for `pnpm`)
- Docker Desktop (for local PostgreSQL 16) or a managed Postgres database (Neon / Supabase)

### 2. Environment Variables
Copy `.env.example` to `.env` and fill in your sandbox credentials (**never commit `.env`**):

```bash
cp .env.example .env
```

Key integrations in `.env`:
- **Database:** `DATABASE_URL` & `TEST_DATABASE_URL` (local Docker Postgres on port `5433`, or Neon/Supabase URL with SSL)
- **Dojah Sandbox:** `DOJAH_BASE_URL=https://sandbox.dojah.io`, `DOJAH_APP_ID`, `DOJAH_PUBLIC_KEY`, `DOJAH_SECRET_KEY`
- **HePaid Sandbox:** `HEPAID_BASE_URL=https://hepaid-be-dev-14573850302.europe-west1.run.app/v1`, `HEPAID_SECRET_KEY`, `HEPAID_WEBHOOK_SECRET`
- **ZeptoMail SMTP:** `SMTP_HOST=smtp.zeptomail.com`, `SMTP_PORT=465`, `SMTP_SECURE=true`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`

### 3. Start PostgreSQL 16 & Run Migrations
```bash
docker compose up -d postgres
corepack pnpm install
corepack pnpm --filter @paysplit/shared build
corepack pnpm db:migrate
```

### 4. Start Development Servers
```bash
npm run dev
```
- **Web App:** `http://localhost:5173`
- **API Server:** `http://localhost:4000` (health check: `GET /api/v1/health`)

---

## Sandbox Testing Reference

- **Dojah Sandbox KYC:**
  - Test NIN: `70123456789` • Test BVN: `22222222222`
  - Unverified users can create wallets, beneficiaries, and split rules, but `POST /api/v1/split-runs/execute`, `POST /api/v1/split-runs/:id/retry`, and `POST /api/v1/beneficiaries/:id/payout` return **`403 KYC_NOT_VERIFIED`** until verified.
- **HePaid Sandbox Pay-In:**
  - Use the in-app **Simulate Salary Pay-In** modal on the Dashboard, or pay the provisioned Wema Bank test account via Monnify's Bank Simulator (`https://websim.sdk.monnify.com/?#/bankingapp`) with your live webhook registered at `https://paysplit-three-sandy.vercel.app/api/v1/webhooks/hepaid`.

---

## Verification & Test Commands

```bash
npm run build       # Build @paysplit/shared, @paysplit/api, and @paysplit/web
npm run typecheck   # Strict TypeScript checks across all workspaces
npm run lint        # ESLint across the entire monorepo
npm test            # 46 tests: shared unit (14) + real PostgreSQL API integration (16) + React RTL/MSW (16)
npm run test:e2e    # Playwright end-to-end suite (install browser first: npx playwright install chromium)
```
