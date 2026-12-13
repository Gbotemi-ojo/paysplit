# PaySplit — System Specification (`SPEC.md`)

## 1. Product Overview

**PaySplit** automatically routes a user's incoming salary into multiple destinations — internal goal-based **Savings Wallets** and external Nigerian bank **Beneficiaries** — according to user-defined ordered **Split Rules** (combining fixed kobo amounts and percentages). Splits run automatically on pay-in / scheduled pay cycles or on demand via a manual trigger.

---

## 2. Monorepo & Locked Tech Stack

```
paysplit/
├── apps/
│   ├── api/            # Express.js + TypeScript + Drizzle ORM (MySQL 8) + Pino + Zod + node-cron
│   └── web/            # React 19 + TypeScript + Vite + Tailwind CSS + shadcn/ui + TanStack Query + Recharts
├── packages/
│   └── shared/         # Shared Zod validation schemas, TypeScript domain types, deterministic kobo money math
├── e2e/                # Playwright end-to-end tests
├── SPEC.md
├── PLAN.md
├── .env.example
└── pnpm-workspace.yaml
```

### Core Technologies
- **Package Manager:** `pnpm` workspaces
- **Shared Package (`@paysplit/shared`):** Pure TypeScript + Zod schemas + BigInt/safe-integer kobo allocation math
- **Backend (`@paysplit/api`):** Node.js 22, Express 5 / Express 4 + TypeScript, Zod, Pino structured logging, Helmet, CORS, `express-rate-limit`, `argon2` (Argon2id), `jsonwebtoken`, `cookie-parser`, `node-cron`, `nodemailer`
- **Database:** MySQL 8 + **Drizzle ORM** (`mysql2/promise`) + `drizzle-kit` migrations. Every monetary column uses `BIGINT` storing **kobo** (`₦1.00 = 100 kobo`). Never `FLOAT` or `DOUBLE`.
- **Frontend (`@paysplit/web`):** React 19, Vite, Tailwind CSS, Radix UI / shadcn-style primitives, TanStack Query, React Hook Form + `@hookform/resolvers/zod`, Lucide Icons, Recharts
- **Testing:** Vitest (unit + API integration with Supertest + React Testing Library + MSW) and Playwright (E2E)

---

## 3. Non-Negotiable Financial & Engineering Invariants

### 3.1 Integer-Only Money Math (Kobo)
- All amounts are represented and stored as integers in minor units (`kobo`, `1 NGN = 100 kobo`) using `BIGINT` in MySQL and `number` (validated safe integer) / `bigint` in TypeScript.
- **Allocation Rule:**
  1. Rules execute in explicit `priority` order (`1, 2, 3, ...`).
  2. Percentage sums across active rules cannot exceed `100.00%` (`10000` basis points).
  3. Fixed allocations cannot be negative (`>= 0`).
  4. During execution on an `incomingAmountKobo`:
     - Fixed rules allocate their exact fixed amount (rejected if total fixed exceeds `incomingAmountKobo`).
     - Percentage rules compute `Math.floor((baseAmount * basisPoints) / 10000)` deterministically.
     - Total allocated must satisfy `totalAllocated <= incomingAmountKobo`.
     - Any leftover/unallocated kobo (including integer rounding remainders) is explicitly retained in the user's primary `COLLECTION` wallet so the conservation invariant ALWAYS holds:
       `SUM(leg_amounts) + remainder === incomingAmountKobo`.

### 3.2 Double-Entry Ledger & ACID Transactions
- Every wallet balance change MUST occur inside a MySQL ACID transaction (`db.transaction`) using row-level locking (`SELECT ... FOR UPDATE`).
- Every balance mutation writes an immutable row to `ledger_entries` recording:
  - `entryType`: `DEBIT` | `CREDIT`
  - `amountKobo` (positive `BIGINT`)
  - `balanceBeforeKobo`, `balanceAfterKobo`
  - `reference` (unique per ledger line)
  - `walletId`, `userId`, `splitRunId`, `splitLegId`, `metadata`

### 3.3 Strict Idempotency
- **Inbound Collection Webhooks:** Deduplicated via unique constraint on `webhook_events(provider, event_reference)` and `ledger_entries(reference)`. Replayed webhooks return `200 OK` (`idempotent: true`) without crediting twice.
- **Outbound Split Executions & Legs:**
  - Every `split_run` has a deterministic `idempotencyKey` (e.g., `split_run:{cycle_key}` for scheduled cycles or `split_run:webhook:{event_ref}` for auto-split).
  - Every `split_leg` has a deterministic `idempotencyKey` (`split_run:{run_id}:rule:{rule_id}`) forwarded to the payment provider on external transfers. Retrying a partially failed run only retries `FAILED` legs and NEVER re-executes `SUCCEEDED` legs.

### 3.4 KYC Enforcement & PII Protection
- Raw NIN and BVN numbers are **never** stored in plaintext or logged:
  - Encrypted at rest using **AES-256-GCM** (`KYC_ENCRYPTION_KEY`, random 12-byte IV + auth tag).
  - Stored alongside a deterministic HMAC-SHA256 hash (for duplicate lookup without decryption) and a masked display string (e.g., `701*****789`, `222*****222`).
- **Disbursement Gate (`requireVerifiedKyc`):** Backend middleware rejects (`403 Forbidden`, code `KYC_NOT_VERIFIED`) any split execution, split leg retry, or external beneficiary payout unless `user.kycStatus === 'VERIFIED'`. Unverified users MAY still configure wallets, beneficiaries, and split rules.

---

## 4. Database Schema (MySQL 8 / Drizzle ORM)

| Table | Purpose & Key Columns |
| :--- | :--- |
| `users` | `id` (UUID), `email` (unique), `passwordHash` (Argon2id), `firstName`, `lastName`, `phone`, `kycStatus` (`UNVERIFIED`/`PENDING`/`VERIFIED`/`REJECTED`), `autoSplitEnabled`, `payCycleFrequency` (`NONE`/`DAILY`/`WEEKLY`/`BIWEEKLY`/`MONTHLY`), `nextPayCycleAt`, `virtualAccountNumber`, `virtualAccountBank`, `virtualAccountName`, `virtualAccountRef`, timestamps |
| `refresh_tokens` | `id`, `userId`, `tokenHash` (SHA-256), `expiresAt`, `revokedAt`, `userAgent`, `ipAddress` |
| `kyc_verifications` | `id`, `userId`, `provider` (`dojah`), `verificationType` (`NIN`/`BVN`/`LIVENESS`/`FULL`), `ninEncrypted`, `ninMasked`, `ninHash`, `bvnEncrypted`, `bvnMasked`, `bvnHash`, `livenessScore`, `selfieMatchConfidence`, `status`, `providerReference`, `verifiedName`, `rejectionReason`, `rawMetadataSanitized`, timestamps |
| `wallets` | `id`, `userId`, `name`, `type` (`COLLECTION`/`SAVINGS`), `currency` (`NGN`), `balanceKobo` (`BIGINT`), `targetAmountKobo` (`BIGINT`, nullable), `isPrimary`, timestamps |
| `beneficiaries` | `id`, `userId`, `nickname`, `bankCode`, `bankName`, `accountNumber`, `accountName`, `isVerified`, `recipientCode`, timestamps |
| `split_rules` | `id`, `userId`, `name`, `priority` (int), `allocationType` (`FIXED`/`PERCENTAGE`), `fixedAmountKobo` (`BIGINT`, nullable), `percentageBps` (int, `100 = 1%`, nullable), `destinationType` (`WALLET`/`BENEFICIARY`), `destinationWalletId`, `destinationBeneficiaryId`, `isActive`, timestamps |
| `split_runs` | `id`, `userId`, `triggerType` (`MANUAL`/`AUTO_PAYIN`/`SCHEDULED`), `idempotencyKey` (unique), `sourceWalletId`, `totalInputKobo`, `totalAllocatedKobo`, `remainderKobo`, `status` (`PENDING`/`PROCESSING`/`COMPLETED`/`PARTIAL_FAILURE`/`FAILED`), `startedAt`, `completedAt`, timestamps |
| `split_legs` | `id`, `splitRunId`, `splitRuleId`, `userId`, `idempotencyKey` (unique), `destinationType` (`WALLET`/`BENEFICIARY`), `destinationWalletId`, `destinationBeneficiaryId`, `destinationLabel`, `amountKobo`, `status` (`PENDING`/`SUCCEEDED`/`FAILED`), `providerReference`, `failureReason`, `attemptCount`, timestamps |
| `ledger_entries` | `id`, `userId`, `walletId`, `entryType` (`CREDIT`/`DEBIT`), `category` (`PAYIN`/`SPLIT_DEBIT`/`SPLIT_CREDIT`/`PAYOUT`/`REFUND`), `amountKobo`, `balanceBeforeKobo`, `balanceAfterKobo`, `reference` (unique), `splitRunId`, `splitLegId`, `description`, `metadata`, `createdAt` |
| `webhook_events` | `id`, `provider`, `eventReference` (unique with provider), `eventType`, `signatureValid`, `payloadHash`, `status` (`PROCESSED`/`IGNORED`/`FAILED`), `processedAt`, `createdAt` |
| `notifications` | `id`, `userId`, `type` (`PAYIN_RECEIVED`/`KYC_UPDATED`/`SPLIT_COMPLETED`/`TRANSFER_FAILED`), `title`, `message`, `isRead`, `metadata`, `createdAt` |

---

## 5. External Sandbox Integrations

### 5.1 Dojah Sandbox KYC (`DojahKycProvider`)
- **Base URL:** `DOJAH_BASE_URL` (`https://sandbox.dojah.io`)
- **Headers:** `AppId: <DOJAH_APP_ID>`, `Authorization: <DOJAH_SECRET_KEY>` (raw secret key, no `Bearer` prefix)
- **Endpoints:**
  - `GET /api/v1/kyc/nin?nin=...` & `POST /api/v1/kyc/nin/verify` (Sandbox test NIN: `70123456789`)
  - `GET /api/v1/kyc/bvn/full?bvn=...` & `POST /api/v1/kyc/bvn/verify` (Sandbox test BVN: `22222222222`)
  - `POST /api/v1/ml/liveness` (Base64 selfie image without data-URI prefix)
- **Public Key (`DOJAH_PUBLIC_KEY`):** Exposed safely via `GET /api/v1/kyc/widget-config` for EasyOnboard client widget initialization.

### 5.2 HePaid Sandbox Payments (`HePaidPaymentProvider` + `PaymentProvider` interface)
- Provision dedicated virtual collection accounts per user.
- Resolve Nigerian bank codes and verify beneficiary bank accounts.
- Execute outbound bank payouts with deterministic `idempotencyKey`.
- Verify HMAC-SHA256 / JWT webhook signatures on `POST /api/v1/webhooks/hepaid`.
- Includes sandbox simulation endpoint `POST /api/v1/payments/sandbox/simulate-payin` for local/staging/E2E testing.

### 5.3 ZeptoMail SMTP (`EmailService`)
- Nodemailer transport configured via `SMTP_HOST=smtp.zeptomail.com`, `SMTP_PORT=465` (SSL) / `587` (TLS), `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (`@talentnation.ai`).
- Sends transactional emails (with safe no-op/capture fallback in test mode) for: pay-in received, KYC status updated, split run completed, and transfer leg failed.

---

## 6. REST API Surface (`/api/v1`)

- **Health:** `GET /health`
- **Auth:** `POST /auth/signup`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/forgot-password`, `POST /auth/reset-password`
- **KYC:** `GET /kyc/status`, `GET /kyc/widget-config`, `POST /kyc/verify-nin`, `POST /kyc/verify-bvn`, `POST /kyc/liveness`, `POST /kyc/submit` (combined NIN/BVN + liveness verification)
- **Payments & Webhooks:** `GET /payments/banks`, `POST /payments/resolve-account`, `POST /payments/virtual-account`, `POST /payments/sandbox/simulate-payin`, `POST /webhooks/hepaid`
- **Wallets & Beneficiaries:** `GET/POST/PATCH/DELETE /wallets`, `GET/POST/DELETE /beneficiaries`, `POST /beneficiaries/:id/payout` *(KYC gated)*
- **Split Rules:** `GET/POST/PATCH/DELETE /split-rules`, `PUT /split-rules/reorder`, `POST /split-rules/preview`
- **Split Runs & Receipts:** `GET /split-runs`, `GET /split-runs/:id`, `POST /split-runs/execute` *(KYC gated)*, `POST /split-runs/:id/retry` *(KYC gated)*, `GET /split-runs/:id/receipt`, `GET /ledger/statement`, `PATCH /schedule`
- **Notifications:** `GET /notifications`, `PATCH /notifications/:id/read`, `POST /notifications/read-all`

---

## 7. Security & Testing Matrix

- **Unit (`packages/shared`, `apps/api`):** Kobo math, rounding remainders, basis points, AES-256-GCM encryption/masking, Dojah/HePaid adapters with mocked HTTP + real sandbox smoke tests.
- **Integration (`apps/api`):** Auth cookie flows, KYC gate (`403` unverified vs `200` verified), webhook deduplication, ledger double-entry conservation, concurrent split execution locking, partial failure + retry without double payout.
- **Component (`apps/web`):** Vitest + React Testing Library + MSW covering auth, KYC banner/flow, split-rule builder live preview, and history receipt view.
- **E2E (`e2e/`):** Playwright journey from signup → KYC verification → virtual account pay-in simulation → split rule setup → split execution → receipt download.
