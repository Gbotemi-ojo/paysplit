import {
  bigint,
  boolean,
  datetime,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  text,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import { sql } from "drizzle-orm";

export const users = mysqlTable(
  "users",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    email: varchar("email", { length: 255 }).notNull(),
    passwordHash: varchar("password_hash", { length: 255 }).notNull(),
    firstName: varchar("first_name", { length: 80 }).notNull(),
    lastName: varchar("last_name", { length: 80 }).notNull(),
    phone: varchar("phone", { length: 24 }),
    kycStatus: mysqlEnum("kyc_status", ["UNVERIFIED", "PENDING", "VERIFIED", "REJECTED"])
      .notNull()
      .default("UNVERIFIED"),
    autoSplitEnabled: boolean("auto_split_enabled").notNull().default(false),
    payCycleFrequency: mysqlEnum("pay_cycle_frequency", [
      "NONE",
      "DAILY",
      "WEEKLY",
      "BIWEEKLY",
      "MONTHLY",
    ])
      .notNull()
      .default("NONE"),
    nextPayCycleAt: datetime("next_pay_cycle_at"),
    virtualAccountNumber: varchar("virtual_account_number", { length: 20 }),
    virtualAccountBank: varchar("virtual_account_bank", { length: 120 }),
    virtualAccountName: varchar("virtual_account_name", { length: 160 }),
    virtualAccountRef: varchar("virtual_account_ref", { length: 120 }),
    emailVerifiedAt: datetime("email_verified_at"),
    emailOtpHash: varchar("email_otp_hash", { length: 64 }),
    emailOtpExpiresAt: datetime("email_otp_expires_at"),
    emailOtpLastSentAt: datetime("email_otp_last_sent_at"),
    emailOtpAttempts: int("email_otp_attempts").notNull().default(0),
    passwordResetTokenHash: varchar("password_reset_token_hash", { length: 64 }),
    passwordResetExpiresAt: datetime("password_reset_expires_at"),
    createdAt: datetime("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("users_email_unique").on(table.email),
    uniqueIndex("users_virtual_account_number_unique").on(table.virtualAccountNumber),
  ],
);

export const refreshTokens = mysqlTable(
  "refresh_tokens",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: datetime("expires_at").notNull(),
    revokedAt: datetime("revoked_at"),
    userAgent: varchar("user_agent", { length: 255 }),
    ipAddress: varchar("ip_address", { length: 64 }),
    createdAt: datetime("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("refresh_tokens_token_hash_unique").on(table.tokenHash),
    index("refresh_tokens_user_id_idx").on(table.userId),
  ],
);

export const kycVerifications = mysqlTable(
  "kyc_verifications",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: varchar("provider", { length: 40 }).notNull().default("dojah"),
    verificationType: mysqlEnum("verification_type", ["NIN", "BVN", "LIVENESS", "FULL"]).notNull(),
    ninEncrypted: text("nin_encrypted"),
    ninMasked: varchar("nin_masked", { length: 32 }),
    ninHash: varchar("nin_hash", { length: 64 }),
    bvnEncrypted: text("bvn_encrypted"),
    bvnMasked: varchar("bvn_masked", { length: 32 }),
    bvnHash: varchar("bvn_hash", { length: 64 }),
    livenessPassed: boolean("liveness_passed"),
    livenessScore: int("liveness_score"),
    selfieMatchPassed: boolean("selfie_match_passed"),
    selfieMatchConfidence: int("selfie_match_confidence"),
    status: mysqlEnum("status", ["UNVERIFIED", "PENDING", "VERIFIED", "REJECTED"]).notNull(),
    providerReference: varchar("provider_reference", { length: 120 }),
    verifiedName: varchar("verified_name", { length: 160 }),
    rejectionReason: text("rejection_reason"),
    rawMetadataSanitized: json("raw_metadata_sanitized").$type<Record<string, unknown>>(),
    createdAt: datetime("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    index("kyc_verifications_user_id_idx").on(table.userId),
    index("kyc_verifications_nin_hash_idx").on(table.ninHash),
    index("kyc_verifications_bvn_hash_idx").on(table.bvnHash),
  ],
);

export const wallets = mysqlTable(
  "wallets",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 80 }).notNull(),
    type: mysqlEnum("type", ["COLLECTION", "SAVINGS"]).notNull().default("SAVINGS"),
    currency: varchar("currency", { length: 3 }).notNull().default("NGN"),
    balanceKobo: bigint("balance_kobo", { mode: "number" }).notNull().default(0),
    targetAmountKobo: bigint("target_amount_kobo", { mode: "number" }),
    isPrimary: boolean("is_primary").notNull().default(false),
    createdAt: datetime("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [index("wallets_user_id_idx").on(table.userId)],
);

export const beneficiaries = mysqlTable(
  "beneficiaries",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    nickname: varchar("nickname", { length: 80 }).notNull(),
    bankCode: varchar("bank_code", { length: 16 }).notNull(),
    bankName: varchar("bank_name", { length: 120 }).notNull(),
    accountNumber: varchar("account_number", { length: 16 }).notNull(),
    accountName: varchar("account_name", { length: 160 }).notNull(),
    isVerified: boolean("is_verified").notNull().default(true),
    recipientCode: varchar("recipient_code", { length: 120 }),
    createdAt: datetime("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    index("beneficiaries_user_id_idx").on(table.userId),
    uniqueIndex("beneficiaries_user_bank_acct_unique").on(
      table.userId,
      table.bankCode,
      table.accountNumber,
    ),
  ],
);

export const splitRules = mysqlTable(
  "split_rules",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(),
    priority: int("priority").notNull().default(1),
    allocationType: mysqlEnum("allocation_type", ["FIXED", "PERCENTAGE"]).notNull(),
    fixedAmountKobo: bigint("fixed_amount_kobo", { mode: "number" }),
    percentageBps: int("percentage_bps"),
    destinationType: mysqlEnum("destination_type", ["WALLET", "BENEFICIARY"]).notNull(),
    destinationWalletId: varchar("destination_wallet_id", { length: 36 }).references(
      () => wallets.id,
      { onDelete: "set null" },
    ),
    destinationBeneficiaryId: varchar("destination_beneficiary_id", { length: 36 }).references(
      () => beneficiaries.id,
      { onDelete: "set null" },
    ),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: datetime("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [index("split_rules_user_priority_idx").on(table.userId, table.priority)],
);

export const splitRuns = mysqlTable(
  "split_runs",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    triggerType: mysqlEnum("trigger_type", ["MANUAL", "AUTO_PAYIN", "SCHEDULED"]).notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull(),
    sourceWalletId: varchar("source_wallet_id", { length: 36 })
      .notNull()
      .references(() => wallets.id),
    totalInputKobo: bigint("total_input_kobo", { mode: "number" }).notNull(),
    totalAllocatedKobo: bigint("total_allocated_kobo", { mode: "number" }).notNull(),
    remainderKobo: bigint("remainder_kobo", { mode: "number" }).notNull(),
    status: mysqlEnum("status", [
      "PENDING",
      "PROCESSING",
      "COMPLETED",
      "PARTIAL_FAILURE",
      "FAILED",
    ])
      .notNull()
      .default("PENDING"),
    startedAt: datetime("started_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    completedAt: datetime("completed_at"),
    createdAt: datetime("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("split_runs_idempotency_key_unique").on(table.idempotencyKey),
    index("split_runs_user_id_idx").on(table.userId),
  ],
);

export const splitLegs = mysqlTable(
  "split_legs",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    splitRunId: varchar("split_run_id", { length: 36 })
      .notNull()
      .references(() => splitRuns.id, { onDelete: "cascade" }),
    splitRuleId: varchar("split_rule_id", { length: 36 }).references(() => splitRules.id, {
      onDelete: "set null",
    }),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    idempotencyKey: varchar("idempotency_key", { length: 180 }).notNull(),
    destinationType: mysqlEnum("destination_type", ["WALLET", "BENEFICIARY"]).notNull(),
    destinationWalletId: varchar("destination_wallet_id", { length: 36 }).references(
      () => wallets.id,
      { onDelete: "set null" },
    ),
    destinationBeneficiaryId: varchar("destination_beneficiary_id", { length: 36 }).references(
      () => beneficiaries.id,
      { onDelete: "set null" },
    ),
    destinationLabel: varchar("destination_label", { length: 160 }).notNull(),
    amountKobo: bigint("amount_kobo", { mode: "number" }).notNull(),
    status: mysqlEnum("status", ["PENDING", "SUCCEEDED", "FAILED"]).notNull().default("PENDING"),
    providerReference: varchar("provider_reference", { length: 140 }),
    failureReason: text("failure_reason"),
    attemptCount: int("attempt_count").notNull().default(0),
    createdAt: datetime("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
    updatedAt: datetime("updated_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("split_legs_idempotency_key_unique").on(table.idempotencyKey),
    index("split_legs_split_run_id_idx").on(table.splitRunId),
  ],
);

export const ledgerEntries = mysqlTable(
  "ledger_entries",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    walletId: varchar("wallet_id", { length: 36 })
      .notNull()
      .references(() => wallets.id, { onDelete: "cascade" }),
    entryType: mysqlEnum("entry_type", ["CREDIT", "DEBIT"]).notNull(),
    category: mysqlEnum("category", [
      "PAYIN",
      "SPLIT_DEBIT",
      "SPLIT_CREDIT",
      "PAYOUT",
      "REFUND",
    ]).notNull(),
    amountKobo: bigint("amount_kobo", { mode: "number" }).notNull(),
    balanceBeforeKobo: bigint("balance_before_kobo", { mode: "number" }).notNull(),
    balanceAfterKobo: bigint("balance_after_kobo", { mode: "number" }).notNull(),
    reference: varchar("reference", { length: 180 }).notNull(),
    splitRunId: varchar("split_run_id", { length: 36 }).references(() => splitRuns.id, {
      onDelete: "set null",
    }),
    splitLegId: varchar("split_leg_id", { length: 36 }).references(() => splitLegs.id, {
      onDelete: "set null",
    }),
    description: varchar("description", { length: 255 }).notNull(),
    metadata: json("metadata").$type<Record<string, unknown>>(),
    createdAt: datetime("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("ledger_entries_reference_unique").on(table.reference),
    index("ledger_entries_wallet_id_idx").on(table.walletId),
    index("ledger_entries_user_id_idx").on(table.userId),
  ],
);

export const webhookEvents = mysqlTable(
  "webhook_events",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    provider: varchar("provider", { length: 40 }).notNull(),
    eventReference: varchar("event_reference", { length: 160 }).notNull(),
    eventType: varchar("event_type", { length: 80 }).notNull(),
    signatureValid: boolean("signature_valid").notNull().default(false),
    payloadHash: varchar("payload_hash", { length: 64 }).notNull(),
    status: mysqlEnum("status", ["PROCESSED", "IGNORED", "FAILED"]).notNull(),
    processedAt: datetime("processed_at"),
    createdAt: datetime("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex("webhook_events_provider_ref_unique").on(table.provider, table.eventReference),
  ],
);

export const notifications = mysqlTable(
  "notifications",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: mysqlEnum("type", [
      "PAYIN_RECEIVED",
      "KYC_UPDATED",
      "SPLIT_COMPLETED",
      "TRANSFER_FAILED",
    ]).notNull(),
    title: varchar("title", { length: 160 }).notNull(),
    message: text("message").notNull(),
    isRead: boolean("is_read").notNull().default(false),
    metadata: json("metadata").$type<Record<string, unknown>>(),
    createdAt: datetime("created_at")
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [index("notifications_user_id_idx").on(table.userId)],
);
