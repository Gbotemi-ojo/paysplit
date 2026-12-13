import type { Pool } from "pg";
import { createDbConnection } from "./client.js";
import { logger } from "../lib/logger.js";

export const CORE_SCHEMA_STATEMENTS: string[] = [
  `DO $$ BEGIN CREATE TYPE kyc_status AS ENUM ('UNVERIFIED','PENDING','VERIFIED','REJECTED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN CREATE TYPE pay_cycle_frequency AS ENUM ('NONE','DAILY','WEEKLY','BIWEEKLY','MONTHLY'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN CREATE TYPE kyc_verification_type AS ENUM ('NIN','BVN','LIVENESS','FULL'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN CREATE TYPE wallet_type AS ENUM ('COLLECTION','SAVINGS'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN CREATE TYPE allocation_type AS ENUM ('FIXED','PERCENTAGE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN CREATE TYPE destination_type AS ENUM ('WALLET','BENEFICIARY'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN CREATE TYPE split_run_trigger AS ENUM ('MANUAL','AUTO_PAYIN','SCHEDULED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN CREATE TYPE split_run_status AS ENUM ('PENDING','PROCESSING','COMPLETED','PARTIAL_FAILURE','FAILED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN CREATE TYPE split_leg_status AS ENUM ('PENDING','SUCCEEDED','FAILED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN CREATE TYPE ledger_entry_type AS ENUM ('CREDIT','DEBIT'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN CREATE TYPE ledger_category AS ENUM ('PAYIN','SPLIT_DEBIT','SPLIT_CREDIT','PAYOUT','REFUND'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN CREATE TYPE webhook_status AS ENUM ('PROCESSED','IGNORED','FAILED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  `DO $$ BEGIN CREATE TYPE notification_type AS ENUM ('PAYIN_RECEIVED','KYC_UPDATED','SPLIT_COMPLETED','TRANSFER_FAILED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,

  `CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(36) PRIMARY KEY,
    email VARCHAR(255) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    first_name VARCHAR(80) NOT NULL,
    last_name VARCHAR(80) NOT NULL,
    phone VARCHAR(24),
    kyc_status kyc_status NOT NULL DEFAULT 'UNVERIFIED',
    auto_split_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    pay_cycle_frequency pay_cycle_frequency NOT NULL DEFAULT 'NONE',
    next_pay_cycle_at TIMESTAMPTZ,
    virtual_account_number VARCHAR(20),
    virtual_account_bank VARCHAR(120),
    virtual_account_name VARCHAR(160),
    virtual_account_ref VARCHAR(120),
    email_verified_at TIMESTAMPTZ,
    email_otp_hash VARCHAR(64),
    email_otp_expires_at TIMESTAMPTZ,
    email_otp_last_sent_at TIMESTAMPTZ,
    email_otp_attempts INTEGER NOT NULL DEFAULT 0,
    password_reset_token_hash VARCHAR(64),
    password_reset_expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users (email)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS users_virtual_account_number_unique ON users (virtual_account_number)`,

  `CREATE TABLE IF NOT EXISTS refresh_tokens (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(64) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    user_agent VARCHAR(255),
    ip_address VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS refresh_tokens_token_hash_unique ON refresh_tokens (token_hash)`,
  `CREATE INDEX IF NOT EXISTS refresh_tokens_user_id_idx ON refresh_tokens (user_id)`,

  `CREATE TABLE IF NOT EXISTS kyc_verifications (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider VARCHAR(40) NOT NULL DEFAULT 'dojah',
    verification_type kyc_verification_type NOT NULL,
    nin_encrypted TEXT,
    nin_masked VARCHAR(32),
    nin_hash VARCHAR(64),
    bvn_encrypted TEXT,
    bvn_masked VARCHAR(32),
    bvn_hash VARCHAR(64),
    liveness_passed BOOLEAN,
    liveness_score INTEGER,
    selfie_match_passed BOOLEAN,
    selfie_match_confidence INTEGER,
    status kyc_status NOT NULL,
    provider_reference VARCHAR(120),
    verified_name VARCHAR(160),
    rejection_reason TEXT,
    raw_metadata_sanitized JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS kyc_verifications_user_id_idx ON kyc_verifications (user_id)`,
  `CREATE INDEX IF NOT EXISTS kyc_verifications_nin_hash_idx ON kyc_verifications (nin_hash)`,
  `CREATE INDEX IF NOT EXISTS kyc_verifications_bvn_hash_idx ON kyc_verifications (bvn_hash)`,

  `CREATE TABLE IF NOT EXISTS wallets (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(80) NOT NULL,
    type wallet_type NOT NULL DEFAULT 'SAVINGS',
    currency VARCHAR(3) NOT NULL DEFAULT 'NGN',
    balance_kobo BIGINT NOT NULL DEFAULT 0,
    target_amount_kobo BIGINT,
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS wallets_user_id_idx ON wallets (user_id)`,

  `CREATE TABLE IF NOT EXISTS beneficiaries (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    nickname VARCHAR(80) NOT NULL,
    bank_code VARCHAR(16) NOT NULL,
    bank_name VARCHAR(120) NOT NULL,
    account_number VARCHAR(16) NOT NULL,
    account_name VARCHAR(160) NOT NULL,
    is_verified BOOLEAN NOT NULL DEFAULT TRUE,
    recipient_code VARCHAR(120),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS beneficiaries_user_id_idx ON beneficiaries (user_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS beneficiaries_user_bank_acct_unique ON beneficiaries (user_id, bank_code, account_number)`,

  `CREATE TABLE IF NOT EXISTS split_rules (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    priority INTEGER NOT NULL DEFAULT 1,
    allocation_type allocation_type NOT NULL,
    fixed_amount_kobo BIGINT,
    percentage_bps INTEGER,
    destination_type destination_type NOT NULL,
    destination_wallet_id VARCHAR(36) REFERENCES wallets(id) ON DELETE SET NULL,
    destination_beneficiary_id VARCHAR(36) REFERENCES beneficiaries(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS split_rules_user_priority_idx ON split_rules (user_id, priority)`,

  `CREATE TABLE IF NOT EXISTS split_runs (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    trigger_type split_run_trigger NOT NULL,
    idempotency_key VARCHAR(160) NOT NULL,
    source_wallet_id VARCHAR(36) NOT NULL REFERENCES wallets(id),
    total_input_kobo BIGINT NOT NULL,
    total_allocated_kobo BIGINT NOT NULL,
    remainder_kobo BIGINT NOT NULL,
    status split_run_status NOT NULL DEFAULT 'PENDING',
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS split_runs_idempotency_key_unique ON split_runs (idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS split_runs_user_id_idx ON split_runs (user_id)`,

  `CREATE TABLE IF NOT EXISTS split_legs (
    id VARCHAR(36) PRIMARY KEY,
    split_run_id VARCHAR(36) NOT NULL REFERENCES split_runs(id) ON DELETE CASCADE,
    split_rule_id VARCHAR(36) REFERENCES split_rules(id) ON DELETE SET NULL,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    idempotency_key VARCHAR(180) NOT NULL,
    destination_type destination_type NOT NULL,
    destination_wallet_id VARCHAR(36) REFERENCES wallets(id) ON DELETE SET NULL,
    destination_beneficiary_id VARCHAR(36) REFERENCES beneficiaries(id) ON DELETE SET NULL,
    destination_label VARCHAR(160) NOT NULL,
    amount_kobo BIGINT NOT NULL,
    status split_leg_status NOT NULL DEFAULT 'PENDING',
    provider_reference VARCHAR(140),
    failure_reason TEXT,
    attempt_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS split_legs_idempotency_key_unique ON split_legs (idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS split_legs_split_run_id_idx ON split_legs (split_run_id)`,

  `CREATE TABLE IF NOT EXISTS ledger_entries (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    wallet_id VARCHAR(36) NOT NULL REFERENCES wallets(id) ON DELETE CASCADE,
    entry_type ledger_entry_type NOT NULL,
    category ledger_category NOT NULL,
    amount_kobo BIGINT NOT NULL,
    balance_before_kobo BIGINT NOT NULL,
    balance_after_kobo BIGINT NOT NULL,
    reference VARCHAR(180) NOT NULL,
    split_run_id VARCHAR(36) REFERENCES split_runs(id) ON DELETE SET NULL,
    split_leg_id VARCHAR(36) REFERENCES split_legs(id) ON DELETE SET NULL,
    description VARCHAR(255) NOT NULL,
    metadata JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS ledger_entries_reference_unique ON ledger_entries (reference)`,
  `CREATE INDEX IF NOT EXISTS ledger_entries_wallet_id_idx ON ledger_entries (wallet_id)`,
  `CREATE INDEX IF NOT EXISTS ledger_entries_user_id_idx ON ledger_entries (user_id)`,

  `CREATE TABLE IF NOT EXISTS webhook_events (
    id VARCHAR(36) PRIMARY KEY,
    provider VARCHAR(40) NOT NULL,
    event_reference VARCHAR(160) NOT NULL,
    event_type VARCHAR(80) NOT NULL,
    signature_valid BOOLEAN NOT NULL DEFAULT FALSE,
    payload_hash VARCHAR(64) NOT NULL,
    status webhook_status NOT NULL,
    processed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS webhook_events_provider_ref_unique ON webhook_events (provider, event_reference)`,

  `CREATE TABLE IF NOT EXISTS notifications (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type notification_type NOT NULL,
    title VARCHAR(160) NOT NULL,
    message TEXT NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    metadata JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS notifications_user_id_idx ON notifications (user_id)`,
];

let schemaReadyPromise: Promise<void> | null = null;

export async function ensureSchema(pool: Pool): Promise<void> {
  for (const statement of CORE_SCHEMA_STATEMENTS) {
    await pool.query(statement);
  }
}

export function ensureSchemaOnce(pool: Pool): Promise<void> {
  if (!schemaReadyPromise) {
    schemaReadyPromise = ensureSchema(pool).catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}

export async function truncateAllTables(pool: Pool): Promise<void> {
  await pool.query(`
    TRUNCATE TABLE
      notifications,
      webhook_events,
      ledger_entries,
      split_legs,
      split_runs,
      split_rules,
      beneficiaries,
      wallets,
      kyc_verifications,
      refresh_tokens,
      users
    RESTART IDENTITY CASCADE
  `);
}

const isDirectExecution =
  process.argv[1]?.endsWith("migrate.ts") || process.argv[1]?.endsWith("migrate.js");

if (isDirectExecution) {
  const conn = createDbConnection();
  ensureSchema(conn.pool)
    .then(async () => {
      logger.info("PostgreSQL schema migrated successfully");
      await conn.pool.end();
    })
    .catch(async (err) => {
      logger.error({ err }, "PostgreSQL schema migration failed");
      await conn.pool.end();
      process.exit(1);
    });
}
