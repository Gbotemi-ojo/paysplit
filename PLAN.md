# PaySplit — Granular Milestone & Execution Plan (`PLAN.md`)

Every milestone ends with typechecking, linting/testing, and a single atomic Conventional Commit (never committing `.env` or secrets).

| # | Commit Message | Deliverables & Verification |
| :--- | :--- | :--- |
| 0 | `docs: add system specification and milestone execution plan` | `SPEC.md`, `PLAN.md`, `.gitignore`, `.env.example` |
| 1 | `chore: initialize pnpm monorepo, typescript configs, eslint, prettier, and env templates` | `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, ESLint + Prettier configs, workspace scripts |
| 2 | `feat(shared): implement integer kobo money math, split allocation engine, and shared zod schemas` | `packages/shared` kobo formatting/parsing, deterministic `calculateSplitAllocation`, Zod DTOs & domain types |
| 3 | `test(shared): add exhaustive unit tests for split rounding, edge cases, and allocation invariants` | Vitest suite proving `SUM(outputs) + remainder === input`, priority ordering, rounding, >100% rejection |
| 4 | `feat(api): scaffold express server, pino logger, error handler, and health check` | `apps/api` Express app, config loader (Zod-validated `.env`), Pino logger, Helmet/CORS/rate-limit, `GET /api/v1/health` |
| 5 | `feat(db): configure drizzle orm with mysql2 and define core schema` | Drizzle MySQL schema (`users`, `refresh_tokens`, `kyc_verifications`, `wallets`, `beneficiaries`, `split_rules`, `split_runs`, `split_legs`, `ledger_entries`, `webhook_events`, `notifications`), connection pool, `drizzle.config.ts`, SQL migration |
| 6 | `feat(auth): implement signup, login, refresh tokens, password hashing, and auth middleware` | Argon2id hashing, HttpOnly JWT access/refresh cookies, auto-provision primary `COLLECTION` wallet on signup, `requireAuth` middleware |
| 7 | `test(auth): add integration tests for auth flows and route protection` | Supertest + Vitest suite for signup, login, refresh, logout, password reset, unauthorized access |
| 8 | `feat(kyc): wire dojah sandbox nin, bvn, and liveness verification` | `DojahKycProvider` (`DOJAH_BASE_URL`, `AppId`, raw `Authorization`), AES-256-GCM encryption + masking for NIN/BVN, KYC endpoints, `requireVerifiedKyc` gate middleware |
| 9 | `test(kyc): add unit and integration tests for kyc verification and disbursement gating` | Unit tests using Dojah sandbox values (`70123456789`, `22222222222`) + integration tests proving `403` before verification and `200` after |
| 10 | `feat(payments): integrate hepaid sandbox adapter for virtual collection accounts, bank lookup, and payouts` | `PaymentProvider` interface, `HePaidPaymentProvider` + Paystack fallback adapter, bank list & account resolution, virtual account provisioning, KYC-gated payouts |
| 11 | `feat(webhooks): implement idempotent collection webhook handler and sandbox pay-in simulator` | HMAC signature verification, `webhook_events` deduplication, ACID `CREDIT` ledger entry with `SELECT ... FOR UPDATE`, sandbox pay-in trigger |
| 12 | `test(payments): add integration tests for webhook deduplication and ledger double-entry consistency` | Replay tests verifying single credit, balance invariant assertions, invalid signature rejection |
| 13 | `feat(rules): build crud endpoints for savings wallets, beneficiaries, and ordered split rules` | CRUD routes for wallets, beneficiaries (with bank account resolution), ordered split rules, priority reorder, live preview endpoint |
| 14 | `feat(engine): build transactional split execution engine, retry mechanism, and pay-cycle cron scheduler` | Transactional split runner with row locking, deterministic idempotency keys (`split_run:{id}:rule:{ruleId}`), partial-failure retry, `node-cron` pay-cycle runner, receipt & statement endpoints |
| 15 | `test(engine): add concurrency, partial-failure retry, and double-run prevention integration tests` | Concurrent execution locking tests, partial failure + retry without double payout, idempotent cycle re-runs |
| 16 | `feat(notifications): wire zeptomail smtp email service and in-app notification endpoints` | Nodemailer ZeptoMail SMTP client, HTML email templates, in-app notification service & endpoints wired to pay-in, KYC, and split events |
| 17 | `feat(web): scaffold react + vite + tailwind + shadcn/ui app shell matching paysplit figma layout` | `apps/web` Vite + React 19 + Tailwind + shadcn/ui primitives, router, TanStack Query, responsive sidebar/topbar shell |
| 18 | `feat(web): build auth pages and kyc onboarding verification flow` | Login/Signup/Reset views, KYC status banner, NIN/BVN + selfie/liveness verification wizard |
| 19 | `feat(web): build dashboard with balances, virtual account card, pay-in simulator, and charts` | Overview KPI cards, virtual account copy card, sandbox pay-in simulator modal, Recharts allocation/volume chart, notifications bell |
| 20 | `feat(web): build interactive split-rule builder with live breakdown preview, wallets, and beneficiaries` | Wallets CRUD, Beneficiaries CRUD with bank verification, Split-Rule Builder with drag/priority ordering, live kobo calculator & validation |
| 21 | `feat(web): build split execution history, transaction detail modal, and downloadable receipts/statements` | Split runs table, leg status badges, retry failed leg button, transaction detail drawer, printable/downloadable receipt & CSV/HTML statement |
| 22 | `test(web): add component tests with react testing library and msw` | RTL + MSW tests covering auth, KYC gate banner, split-rule preview math, and receipt rendering |
| 23 | `test(e2e): add playwright end-to-end test suite covering full user lifecycle` | Playwright E2E spec: signup → KYC gate → verify KYC → simulate pay-in → create rules → run split → download receipt |
| 24 | `docs: write comprehensive README.md and ARCHITECTURE_AND_TOOL_CHOICES.md` | Setup instructions, env guide, architecture diagrams, invariants, test execution guide |
