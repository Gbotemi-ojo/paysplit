import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

export const kycStatusEnum = pgEnum("kyc_status", [
  "UNVERIFIED",
  "PENDING",
  "VERIFIED",
  "REJECTED",
]);

export const payCycleFrequencyEnum = pgEnum("pay_cycle_frequency", [
  "NONE",
  "DAILY",
  "WEEKLY",
  "BIWEEKLY",
  "MONTHLY",
]);

export const kycVerificationTypeEnum = pgEnum("kyc_verification_type", [
  "NIN",
  "BVN",
  "LIVENESS",
  "FULL",
]);

export const walletTypeEnum = pgEnum("wallet_type", ["COLLECTION", "SAVINGS"]);

export const allocationTypeEnum = pgEnum("allocation_type", ["FIXED", "PERCENTAGE"]);

export const destinationTypeEnum = pgEnum("destination_type", ["WALLET", "BENEFICIARY"]);

export const splitRunTriggerEnum = pgEnum("split_run_trigger", [
  "MANUAL",
  "AUTO_PAYIN",
  "SCHEDULED",
]);

export const splitRunStatusEnum = pgEnum("split_run_status", [
  "PENDING",
  "PROCESSING",
  "COMPLETED",
  "PARTIAL_FAILURE",
  "FAILED",
]);

export const splitLegStatusEnum = pgEnum("split_leg_status", ["PENDING", "SUCCEEDED", "FAILED"]);

export const ledgerEntryTypeEnum = pgEnum("ledger_entry_type", ["CREDIT", "DEBIT"]);

export const ledgerCategoryEnum = pgEnum("ledger_category", [
  "PAYIN",
  "SPLIT_DEBIT",
  "SPLIT_CREDIT",
  "PAYOUT",
  "REFUND",
]);

export const webhookStatusEnum = pgEnum("webhook_status", ["PROCESSED", "IGNORED", "FAILED"]);

export const notificationTypeEnum = pgEnum("notification_type", [
  "PAYIN_RECEIVED",
  "KYC_UPDATED",
  "SPLIT_COMPLETED",
  "TRANSFER_FAILED",
]);

export const users = pgTable(
  "users",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    email: varchar("email", { length: 255 }).notNull(),
    passwordHash: varchar("password_hash", { length: 255 }).notNull(),
    firstName: varchar("first_name", { length: 80 }).notNull(),
    lastName: varchar("last_name", { length: 80 }).notNull(),
    phone: varchar("phone", { length: 24 }),
    kycStatus: kycStatusEnum("kyc_status").notNull().default("UNVERIFIED"),
    autoSplitEnabled: boolean("auto_split_enabled").notNull().default(false),
    payCycleFrequency: payCycleFrequencyEnum("pay_cycle_frequency").notNull().default("NONE"),
    nextPayCycleAt: timestamp("next_pay_cycle_at", { withTimezone: true }),
    virtualAccountNumber: varchar("virtual_account_number", { length: 20 }),
    virtualAccountBank: varchar("virtual_account_bank", { length: 120 }),
    virtualAccountName: varchar("virtual_account_name", { length: 160 }),
    virtualAccountRef: varchar("virtual_account_ref", { length: 120 }),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    emailOtpHash: varchar("email_otp_hash", { length: 64 }),
    emailOtpExpiresAt: timestamp("email_otp_expires_at", { withTimezone: true }),
    emailOtpLastSentAt: timestamp("email_otp_last_sent_at", { withTimezone: true }),
    emailOtpAttempts: integer("email_otp_attempts").notNull().default(0),
    passwordResetTokenHash: varchar("password_reset_token_hash", { length: 64 }),
    passwordResetExpiresAt: timestamp("password_reset_expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("users_email_unique").on(table.email),
    uniqueIndex("users_virtual_account_number_unique").on(table.virtualAccountNumber),
  ],
);

export const refreshTokens = pgTable(
  "refresh_tokens",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    userAgent: varchar("user_agent", { length: 255 }),
    ipAddress: varchar("ip_address", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("refresh_tokens_token_hash_unique").on(table.tokenHash),
    index("refresh_tokens_user_id_idx").on(table.userId),
  ],
);

export const kycVerifications = pgTable(
  "kyc_verifications",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: varchar("provider", { length: 40 }).notNull().default("dojah"),
    verificationType: kycVerificationTypeEnum("verification_type").notNull(),
    ninEncrypted: text("nin_encrypted"),
    ninMasked: varchar("nin_masked", { length: 32 }),
    ninHash: varchar("nin_hash", { length: 64 }),
    bvnEncrypted: text("bvn_encrypted"),
    bvnMasked: varchar("bvn_masked", { length: 32 }),
    bvnHash: varchar("bvn_hash", { length: 64 }),
    livenessPassed: boolean("liveness_passed"),
    livenessScore: integer("liveness_score"),
    selfieMatchPassed: boolean("selfie_match_passed"),
    selfieMatchConfidence: integer("selfie_match_confidence"),
    status: kycStatusEnum("status").notNull(),
    providerReference: varchar("provider_reference", { length: 120 }),
    verifiedName: varchar("verified_name", { length: 160 }),
    rejectionReason: text("rejection_reason"),
    rawMetadataSanitized: jsonb("raw_metadata_sanitized").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("kyc_verifications_user_id_idx").on(table.userId),
    index("kyc_verifications_nin_hash_idx").on(table.ninHash),
    index("kyc_verifications_bvn_hash_idx").on(table.bvnHash),
  ],
);

export const wallets = pgTable(
  "wallets",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 80 }).notNull(),
    type: walletTypeEnum("type").notNull().default("SAVINGS"),
    currency: varchar("currency", { length: 3 }).notNull().default("NGN"),
    balanceKobo: bigint("balance_kobo", { mode: "number" }).notNull().default(0),
    targetAmountKobo: bigint("target_amount_kobo", { mode: "number" }),
    isPrimary: boolean("is_primary").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("wallets_user_id_idx").on(table.userId)],
);

export const beneficiaries = pgTable(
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
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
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

export const splitRules = pgTable(
  "split_rules",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(),
    priority: integer("priority").notNull().default(1),
    allocationType: allocationTypeEnum("allocation_type").notNull(),
    fixedAmountKobo: bigint("fixed_amount_kobo", { mode: "number" }),
    percentageBps: integer("percentage_bps"),
    destinationType: destinationTypeEnum("destination_type").notNull(),
    destinationWalletId: varchar("destination_wallet_id", { length: 36 }).references(
      () => wallets.id,
      { onDelete: "set null" },
    ),
    destinationBeneficiaryId: varchar("destination_beneficiary_id", { length: 36 }).references(
      () => beneficiaries.id,
      { onDelete: "set null" },
    ),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("split_rules_user_priority_idx").on(table.userId, table.priority)],
);

export const splitRuns = pgTable(
  "split_runs",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    triggerType: splitRunTriggerEnum("trigger_type").notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull(),
    sourceWalletId: varchar("source_wallet_id", { length: 36 })
      .notNull()
      .references(() => wallets.id),
    totalInputKobo: bigint("total_input_kobo", { mode: "number" }).notNull(),
    totalAllocatedKobo: bigint("total_allocated_kobo", { mode: "number" }).notNull(),
    remainderKobo: bigint("remainder_kobo", { mode: "number" }).notNull(),
    status: splitRunStatusEnum("status").notNull().default("PENDING"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("split_runs_idempotency_key_unique").on(table.idempotencyKey),
    index("split_runs_user_id_idx").on(table.userId),
  ],
);

export const splitLegs = pgTable(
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
    destinationType: destinationTypeEnum("destination_type").notNull(),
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
    status: splitLegStatusEnum("status").notNull().default("PENDING"),
    providerReference: varchar("provider_reference", { length: 140 }),
    failureReason: text("failure_reason"),
    attemptCount: integer("attempt_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("split_legs_idempotency_key_unique").on(table.idempotencyKey),
    index("split_legs_split_run_id_idx").on(table.splitRunId),
  ],
);

export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    walletId: varchar("wallet_id", { length: 36 })
      .notNull()
      .references(() => wallets.id, { onDelete: "cascade" }),
    entryType: ledgerEntryTypeEnum("entry_type").notNull(),
    category: ledgerCategoryEnum("category").notNull(),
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
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("ledger_entries_reference_unique").on(table.reference),
    index("ledger_entries_wallet_id_idx").on(table.walletId),
    index("ledger_entries_user_id_idx").on(table.userId),
  ],
);

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    provider: varchar("provider", { length: 40 }).notNull(),
    eventReference: varchar("event_reference", { length: 160 }).notNull(),
    eventType: varchar("event_type", { length: 80 }).notNull(),
    signatureValid: boolean("signature_valid").notNull().default(false),
    payloadHash: varchar("payload_hash", { length: 64 }).notNull(),
    status: webhookStatusEnum("status").notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("webhook_events_provider_ref_unique").on(table.provider, table.eventReference),
  ],
);

export const notifications = pgTable(
  "notifications",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    userId: varchar("user_id", { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: notificationTypeEnum("type").notNull(),
    title: varchar("title", { length: 160 }).notNull(),
    message: text("message").notNull(),
    isRead: boolean("is_read").notNull().default(false),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("notifications_user_id_idx").on(table.userId)],
);
