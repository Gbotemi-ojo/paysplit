# Architecture & Tool Choices (`ARCHITECTURE_AND_TOOL_CHOICES.md`)

## 1. High-Level System Architecture

```mermaid
flowchart LR
  Web["React 19 + Vite + Tailwind\n(apps/web)"] -->|"HttpOnly Cookies / JSON"| Api["Express + TypeScript API\n(apps/api)"]
  Shared["@paysplit/shared\n(Kobo Math + Zod Schemas)"] --> Web
  Shared --> Api
  Api -->|"Drizzle ORM (node-postgres)\nACID + FOR UPDATE"| Postgres[("PostgreSQL 16 / Neon\nBIGINT Kobo Ledger")]
  Api -->|"AppId + Raw Auth"| Dojah["Dojah Sandbox API\n(NIN, BVN, Liveness)"]
  Api -->|"Bearer + Idempotency-Key"| HePaid["HePaid Sandbox\n(Virtual Accounts + Payouts)"]
  HePaid -->|"HMAC-SHA256 Webhook"| Api
  Api -->|"Nodemailer SSL/TLS"| Zepto["ZeptoMail SMTP\n(@talentnation.ai)"]
  Cron["node-cron Pay-Cycle Runner"] --> Api
```

---

## 2. Non-Negotiable Financial & Security Invariants

### 2.1 Integer-Only Kobo Math (`packages/shared/src/money.ts`)
- Every monetary column in MySQL uses `BIGINT` (`bigint({ mode: "number" })` in Drizzle) storing **kobo** (`₦1.00 = 100 kobo`). Floating-point types (`FLOAT`, `DOUBLE`, `DECIMAL` converted to JS floats) are banned.
- `nairaToKobo` parses decimal strings with `BigInt` string splitting so inputs like `"19.99"` never suffer IEEE 754 precision errors (`19.99 * 100 === 1998.9999999999998`).
- Percentage allocations are stored in integer **basis points** (`1% = 100 bps`, `100% = 10000 bps`) and evaluated using `BigInt` floor division:
  `(BigInt(incomingKobo) * BigInt(percentageBps)) / 10000n`.
- Any unallocated amount or floor-rounding remainder is explicitly retained in the user's primary `COLLECTION` wallet, asserting at runtime:
  `SUM(allocations) + remainderKobo === incomingAmountKobo`.

### 2.2 Double-Entry Immutable Ledger & Deadlock-Free Concurrency
- All balance updates execute inside `db.transaction` via `creditWalletInTx`, `debitWalletInTx`, and `transferBetweenWalletsInTx` (`apps/api/src/modules/payments/ledger.service.ts`).
- Every mutation appends an immutable row to `ledger_entries` with `entryType`, `category`, `amountKobo`, `balanceBeforeKobo`, `balanceAfterKobo`, and a globally unique `reference`.
- **Deadlock Prevention:** In `SplitEngineService.executeSplit`, all of a user's wallets are locked up front in deterministic primary-key order (`ORDER BY id ASC FOR UPDATE`). Concurrent split requests serialize cleanly on the wallet locks without InnoDB gap-lock deadlocks or double-spend races.

### 2.3 Strict Idempotency & Partial-Failure Recovery
- **Inbound Webhooks (`POST /api/v1/webhooks/hepaid`):** Verified via HMAC-SHA256 against the raw request body (`req.rawBody`) and deduplicated on `(provider, event_reference)` inside the same transaction as the wallet credit.
- **Outbound Splits & Legs:**
  - `split_runs.idempotency_key` deduplicates manual, webhook auto-split, and scheduled pay-cycle runs.
  - `split_legs.idempotency_key` (`split_run:{runId}:rule:{ruleId}`) is sent as `Idempotency-Key` to HePaid on beneficiary transfers.
  - If an external beneficiary transfer fails, its reserved kobo is immediately returned via an immutable `REFUND` ledger entry, the leg is marked `FAILED`, and the run becomes `PARTIAL_FAILURE`. Calling `POST /api/v1/split-runs/:id/retry` retries **only** `FAILED` legs and never re-pays `SUCCEEDED` legs.

### 2.4 KYC Enforcement & PII Encryption
- Raw NIN and BVN numbers are encrypted before persistence using **AES-256-GCM** (`v1:<iv>:<authTag>:<ciphertext>`), paired with an HMAC-SHA256 lookup hash (`KYC_HASH_PEPPER`) and a masked display value (`701*****789`, `222*****222`).
- Pino logger redacts `authorization`, `cookie`, `appid`, `password`, `nin`, `bvn`, `selfieImage`, and API secrets automatically.
- `requireVerifiedKyc` middleware (plus service-level checks inside `SplitEngineService` and `PaymentsService`) rejects any disbursement or split execution with `403 KYC_NOT_VERIFIED` unless `user.kycStatus === "VERIFIED"`.

---

## 3. Tool & Library Choices

| Layer | Choice | Rationale |
| :--- | :--- | :--- |
| Monorepo | `pnpm` workspaces | Fast disk-efficient linking; shares `@paysplit/shared` money math and Zod schemas identically between backend and frontend |
| API Framework | Express + TypeScript + Zod + Pino | Minimal overhead, deterministic raw-body capture for webhook HMAC verification, structured JSON logging with built-in PII redaction |
| ORM & Database | Drizzle ORM + `pg` + PostgreSQL 16 (Neon / Supabase) | Type-safe SQL close to the metal with explicit `.for("update")` row locking, exact `BIGINT` kobo columns, and 1-click native Vercel Marketplace integration |
| Authentication | Argon2id + JWT in `HttpOnly`, `SameSite=Strict` cookies | Memory-hard password hashing resistant to GPU cracking; HttpOnly cookies mitigate XSS token theft; DB-backed refresh token rotation enables instant revocation |
| KYC Provider | `DojahKycProvider` (`KycProvider` interface) | Directly wired to `https://sandbox.dojah.io` (`AppId` + raw `Authorization`), cleanly swappable with deterministic test doubles in CI |
| Payments | `HePaidPaymentProvider` + `PaystackPaymentProvider` fallback | Uniform `PaymentProvider` interface supporting virtual collection accounts, bank lookup, idempotent transfers, and HMAC webhook verification |
| Frontend | React 19 + Vite + Tailwind CSS v4 + TanStack Query + Recharts | Fast HMR, declarative server-state caching/invalidation, shared kobo live split preview calculator |
| Testing | Vitest + Supertest + Real MySQL 8.4 + RTL + MSW + Playwright | End-to-end confidence from pure math invariants to InnoDB locking concurrency and full browser lifecycle |
