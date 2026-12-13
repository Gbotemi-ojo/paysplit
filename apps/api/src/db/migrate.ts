import type mysql from "mysql2/promise";
import { createDbConnection } from "./client.js";
import { logger } from "../lib/logger.js";

export const CORE_SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(36) PRIMARY KEY,
    email VARCHAR(255) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    first_name VARCHAR(80) NOT NULL,
    last_name VARCHAR(80) NOT NULL,
    phone VARCHAR(24) NULL,
    kyc_status ENUM('UNVERIFIED','PENDING','VERIFIED','REJECTED') NOT NULL DEFAULT 'UNVERIFIED',
    auto_split_enabled TINYINT(1) NOT NULL DEFAULT 0,
    pay_cycle_frequency ENUM('NONE','DAILY','WEEKLY','BIWEEKLY','MONTHLY') NOT NULL DEFAULT 'NONE',
    next_pay_cycle_at DATETIME NULL,
    virtual_account_number VARCHAR(20) NULL,
    virtual_account_bank VARCHAR(120) NULL,
    virtual_account_name VARCHAR(160) NULL,
    virtual_account_ref VARCHAR(120) NULL,
    email_verified_at DATETIME NULL,
    email_otp_hash VARCHAR(64) NULL,
    email_otp_expires_at DATETIME NULL,
    email_otp_last_sent_at DATETIME NULL,
    email_otp_attempts INT NOT NULL DEFAULT 0,
    password_reset_token_hash VARCHAR(64) NULL,
    password_reset_expires_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY users_email_unique (email),
    UNIQUE KEY users_virtual_account_number_unique (virtual_account_number)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS refresh_tokens (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    token_hash VARCHAR(64) NOT NULL,
    expires_at DATETIME NOT NULL,
    revoked_at DATETIME NULL,
    user_agent VARCHAR(255) NULL,
    ip_address VARCHAR(64) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY refresh_tokens_token_hash_unique (token_hash),
    KEY refresh_tokens_user_id_idx (user_id),
    CONSTRAINT fk_refresh_tokens_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS kyc_verifications (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    provider VARCHAR(40) NOT NULL DEFAULT 'dojah',
    verification_type ENUM('NIN','BVN','LIVENESS','FULL') NOT NULL,
    nin_encrypted TEXT NULL,
    nin_masked VARCHAR(32) NULL,
    nin_hash VARCHAR(64) NULL,
    bvn_encrypted TEXT NULL,
    bvn_masked VARCHAR(32) NULL,
    bvn_hash VARCHAR(64) NULL,
    liveness_passed TINYINT(1) NULL,
    liveness_score INT NULL,
    selfie_match_passed TINYINT(1) NULL,
    selfie_match_confidence INT NULL,
    status ENUM('UNVERIFIED','PENDING','VERIFIED','REJECTED') NOT NULL,
    provider_reference VARCHAR(120) NULL,
    verified_name VARCHAR(160) NULL,
    rejection_reason TEXT NULL,
    raw_metadata_sanitized JSON NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY kyc_verifications_user_id_idx (user_id),
    KEY kyc_verifications_nin_hash_idx (nin_hash),
    KEY kyc_verifications_bvn_hash_idx (bvn_hash),
    CONSTRAINT fk_kyc_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS wallets (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    name VARCHAR(80) NOT NULL,
    type ENUM('COLLECTION','SAVINGS') NOT NULL DEFAULT 'SAVINGS',
    currency VARCHAR(3) NOT NULL DEFAULT 'NGN',
    balance_kobo BIGINT NOT NULL DEFAULT 0,
    target_amount_kobo BIGINT NULL,
    is_primary TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY wallets_user_id_idx (user_id),
    CONSTRAINT fk_wallets_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS beneficiaries (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    nickname VARCHAR(80) NOT NULL,
    bank_code VARCHAR(16) NOT NULL,
    bank_name VARCHAR(120) NOT NULL,
    account_number VARCHAR(16) NOT NULL,
    account_name VARCHAR(160) NOT NULL,
    is_verified TINYINT(1) NOT NULL DEFAULT 1,
    recipient_code VARCHAR(120) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY beneficiaries_user_id_idx (user_id),
    UNIQUE KEY beneficiaries_user_bank_acct_unique (user_id, bank_code, account_number),
    CONSTRAINT fk_beneficiaries_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS split_rules (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    name VARCHAR(100) NOT NULL,
    priority INT NOT NULL DEFAULT 1,
    allocation_type ENUM('FIXED','PERCENTAGE') NOT NULL,
    fixed_amount_kobo BIGINT NULL,
    percentage_bps INT NULL,
    destination_type ENUM('WALLET','BENEFICIARY') NOT NULL,
    destination_wallet_id VARCHAR(36) NULL,
    destination_beneficiary_id VARCHAR(36) NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY split_rules_user_priority_idx (user_id, priority),
    CONSTRAINT fk_split_rules_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_split_rules_wallet FOREIGN KEY (destination_wallet_id) REFERENCES wallets(id) ON DELETE SET NULL,
    CONSTRAINT fk_split_rules_beneficiary FOREIGN KEY (destination_beneficiary_id) REFERENCES beneficiaries(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS split_runs (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    trigger_type ENUM('MANUAL','AUTO_PAYIN','SCHEDULED') NOT NULL,
    idempotency_key VARCHAR(160) NOT NULL,
    source_wallet_id VARCHAR(36) NOT NULL,
    total_input_kobo BIGINT NOT NULL,
    total_allocated_kobo BIGINT NOT NULL,
    remainder_kobo BIGINT NOT NULL,
    status ENUM('PENDING','PROCESSING','COMPLETED','PARTIAL_FAILURE','FAILED') NOT NULL DEFAULT 'PENDING',
    started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY split_runs_idempotency_key_unique (idempotency_key),
    KEY split_runs_user_id_idx (user_id),
    CONSTRAINT fk_split_runs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_split_runs_wallet FOREIGN KEY (source_wallet_id) REFERENCES wallets(id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS split_legs (
    id VARCHAR(36) PRIMARY KEY,
    split_run_id VARCHAR(36) NOT NULL,
    split_rule_id VARCHAR(36) NULL,
    user_id VARCHAR(36) NOT NULL,
    idempotency_key VARCHAR(180) NOT NULL,
    destination_type ENUM('WALLET','BENEFICIARY') NOT NULL,
    destination_wallet_id VARCHAR(36) NULL,
    destination_beneficiary_id VARCHAR(36) NULL,
    destination_label VARCHAR(160) NOT NULL,
    amount_kobo BIGINT NOT NULL,
    status ENUM('PENDING','SUCCEEDED','FAILED') NOT NULL DEFAULT 'PENDING',
    provider_reference VARCHAR(140) NULL,
    failure_reason TEXT NULL,
    attempt_count INT NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY split_legs_idempotency_key_unique (idempotency_key),
    KEY split_legs_split_run_id_idx (split_run_id),
    CONSTRAINT fk_split_legs_run FOREIGN KEY (split_run_id) REFERENCES split_runs(id) ON DELETE CASCADE,
    CONSTRAINT fk_split_legs_rule FOREIGN KEY (split_rule_id) REFERENCES split_rules(id) ON DELETE SET NULL,
    CONSTRAINT fk_split_legs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_split_legs_wallet FOREIGN KEY (destination_wallet_id) REFERENCES wallets(id) ON DELETE SET NULL,
    CONSTRAINT fk_split_legs_beneficiary FOREIGN KEY (destination_beneficiary_id) REFERENCES beneficiaries(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS ledger_entries (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    wallet_id VARCHAR(36) NOT NULL,
    entry_type ENUM('CREDIT','DEBIT') NOT NULL,
    category ENUM('PAYIN','SPLIT_DEBIT','SPLIT_CREDIT','PAYOUT','REFUND') NOT NULL,
    amount_kobo BIGINT NOT NULL,
    balance_before_kobo BIGINT NOT NULL,
    balance_after_kobo BIGINT NOT NULL,
    reference VARCHAR(180) NOT NULL,
    split_run_id VARCHAR(36) NULL,
    split_leg_id VARCHAR(36) NULL,
    description VARCHAR(255) NOT NULL,
    metadata JSON NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY ledger_entries_reference_unique (reference),
    KEY ledger_entries_wallet_id_idx (wallet_id),
    KEY ledger_entries_user_id_idx (user_id),
    CONSTRAINT fk_ledger_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_ledger_wallet FOREIGN KEY (wallet_id) REFERENCES wallets(id) ON DELETE CASCADE,
    CONSTRAINT fk_ledger_run FOREIGN KEY (split_run_id) REFERENCES split_runs(id) ON DELETE SET NULL,
    CONSTRAINT fk_ledger_leg FOREIGN KEY (split_leg_id) REFERENCES split_legs(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS webhook_events (
    id VARCHAR(36) PRIMARY KEY,
    provider VARCHAR(40) NOT NULL,
    event_reference VARCHAR(160) NOT NULL,
    event_type VARCHAR(80) NOT NULL,
    signature_valid TINYINT(1) NOT NULL DEFAULT 0,
    payload_hash VARCHAR(64) NOT NULL,
    status ENUM('PROCESSED','IGNORED','FAILED') NOT NULL,
    processed_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY webhook_events_provider_ref_unique (provider, event_reference)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS notifications (
    id VARCHAR(36) PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    type ENUM('PAYIN_RECEIVED','KYC_UPDATED','SPLIT_COMPLETED','TRANSFER_FAILED') NOT NULL,
    title VARCHAR(160) NOT NULL,
    message TEXT NOT NULL,
    is_read TINYINT(1) NOT NULL DEFAULT 0,
    metadata JSON NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY notifications_user_id_idx (user_id),
    CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

export async function ensureSchema(pool: mysql.Pool): Promise<void> {
  for (const statement of CORE_SCHEMA_STATEMENTS) {
    await pool.query(statement);
  }

  // Idempotent additive column migrations for existing databases
  const additiveColumns: Array<{ column: string; ddl: string }> = [
    { column: "email_verified_at", ddl: "ADD COLUMN email_verified_at DATETIME NULL AFTER virtual_account_ref" },
    { column: "email_otp_hash", ddl: "ADD COLUMN email_otp_hash VARCHAR(64) NULL AFTER email_verified_at" },
    { column: "email_otp_expires_at", ddl: "ADD COLUMN email_otp_expires_at DATETIME NULL AFTER email_otp_hash" },
    { column: "email_otp_last_sent_at", ddl: "ADD COLUMN email_otp_last_sent_at DATETIME NULL AFTER email_otp_expires_at" },
    { column: "email_otp_attempts", ddl: "ADD COLUMN email_otp_attempts INT NOT NULL DEFAULT 0 AFTER email_otp_last_sent_at" },
  ];

  const [rows] = await pool.query("SHOW COLUMNS FROM users");
  const existingCols = new Set((rows as Array<{ Field: string }>).map((r) => r.Field));
  for (const col of additiveColumns) {
    if (!existingCols.has(col.column)) {
      await pool.query(`ALTER TABLE users ${col.ddl}`);
    }
  }
}

export async function truncateAllTables(pool: mysql.Pool): Promise<void> {
  await pool.query("SET FOREIGN_KEY_CHECKS = 0");
  const tables = [
    "notifications",
    "webhook_events",
    "ledger_entries",
    "split_legs",
    "split_runs",
    "split_rules",
    "beneficiaries",
    "wallets",
    "kyc_verifications",
    "refresh_tokens",
    "users",
  ];
  for (const table of tables) {
    await pool.query(`TRUNCATE TABLE ${table}`);
  }
  await pool.query("SET FOREIGN_KEY_CHECKS = 1");
}

const isDirectExecution =
  process.argv[1]?.endsWith("migrate.ts") || process.argv[1]?.endsWith("migrate.js");

if (isDirectExecution) {
  const conn = createDbConnection();
  ensureSchema(conn.pool)
    .then(async () => {
      logger.info("MySQL schema migrated successfully");
      await conn.pool.end();
    })
    .catch(async (err) => {
      logger.error({ err }, "MySQL schema migration failed");
      await conn.pool.end();
      process.exit(1);
    });
}
