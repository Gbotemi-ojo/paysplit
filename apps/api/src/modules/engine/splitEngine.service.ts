import { and, asc, desc, eq } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import {
  buildSplitLegIdempotencyKey,
  calculateSplitAllocation,
  formatNaira,
  type SplitRuleInput,
  type SplitRunStatus,
  type SplitRunTrigger,
} from "@paysplit/shared";
import type { Database } from "../../db/client.js";
import {
  beneficiaries,
  ledgerEntries,
  splitLegs,
  splitRules,
  splitRuns,
  users,
  wallets,
} from "../../db/schema.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import {
  creditWalletInTx,
  debitWalletInTx,
  transferBetweenWalletsInTx,
} from "../payments/ledger.service.js";
import type { PaymentProvider } from "../payments/payment.provider.js";

export interface SplitLifecycleHooks {
  onSplitCompleted?: (event: {
    userId: string;
    splitRunId: string;
    status: SplitRunStatus;
    totalInputKobo: number;
    totalAllocatedKobo: number;
    remainderKobo: number;
    succeededCount: number;
    failedCount: number;
  }) => Promise<void> | void;
  onTransferFailed?: (event: {
    userId: string;
    splitRunId: string;
    splitLegId: string;
    destinationLabel: string;
    amountKobo: number;
    reason: string;
  }) => Promise<void> | void;
}

export class SplitEngineService {
  constructor(
    private readonly db: Database,
    private readonly paymentProvider: PaymentProvider,
    private readonly hooks: SplitLifecycleHooks = {},
  ) {}

  async executeSplit(input: {
    userId: string;
    triggerType: SplitRunTrigger;
    amountKobo?: number;
    idempotencyKey?: string;
  }) {
    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(users.id, input.userId))
      .limit(1);

    if (!user) {
      throw new NotFoundError("User not found");
    }
    if (user.kycStatus !== "VERIFIED") {
      throw new ForbiddenError(
        "KYC verification is required before executing splits",
        "KYC_NOT_VERIFIED",
      );
    }

    const runIdempotencyKey = input.idempotencyKey ?? `split_run:manual:${uuidv4()}`;

    // Phase 1: Atomic reservation & internal wallet legs inside MySQL transaction with FOR UPDATE
    const reservation = await this.db.transaction(async (tx) => {
      // Lock all of this user's wallets in deterministic ID order first to serialize
      // concurrent split runs cleanly without InnoDB gap-lock deadlocks.
      const walletRows = await tx
        .select()
        .from(wallets)
        .where(eq(wallets.userId, input.userId))
        .orderBy(asc(wallets.id))
        .for("update");

      const [existingRun] = await tx
        .select()
        .from(splitRuns)
        .where(eq(splitRuns.idempotencyKey, runIdempotencyKey))
        .limit(1);

      if (existingRun) {
        return { deduplicated: true as const, runId: existingRun.id };
      }

      const collectionWallet = walletRows.find((w) => w.type === "COLLECTION");

      if (!collectionWallet) {
        throw new NotFoundError("Collection wallet not found");
      }

      const availableKobo = Number(collectionWallet.balanceKobo);
      const inputAmountKobo = input.amountKobo ?? availableKobo;

      if (inputAmountKobo <= 0) {
        throw new BadRequestError("No available balance to split", "ZERO_SPLIT_AMOUNT");
      }
      if (inputAmountKobo > availableKobo) {
        throw new BadRequestError(
          `Insufficient collection balance (${formatNaira(availableKobo)} available, ${formatNaira(inputAmountKobo)} requested)`,
          "INSUFFICIENT_BALANCE",
        );
      }

      const [ruleRows, beneficiaryRows] = await Promise.all([
        tx
          .select()
          .from(splitRules)
          .where(and(eq(splitRules.userId, input.userId), eq(splitRules.isActive, true)))
          .orderBy(asc(splitRules.priority), asc(splitRules.createdAt)),
        tx.select().from(beneficiaries).where(eq(beneficiaries.userId, input.userId)),
      ]);

      if (ruleRows.length === 0) {
        throw new BadRequestError("Configure at least one active split rule first", "NO_ACTIVE_RULES");
      }

      const walletMap = new Map(walletRows.map((w) => [w.id, w]));
      const beneficiaryMap = new Map(beneficiaryRows.map((b) => [b.id, b]));

      const ruleInputs: SplitRuleInput[] = ruleRows.map((r) => {
        let destinationLabel = r.name;
        if (r.destinationType === "WALLET" && r.destinationWalletId) {
          const w = walletMap.get(r.destinationWalletId);
          if (w) destinationLabel = `${w.name} (Wallet)`;
        } else if (r.destinationType === "BENEFICIARY" && r.destinationBeneficiaryId) {
          const b = beneficiaryMap.get(r.destinationBeneficiaryId);
          if (b) destinationLabel = `${b.nickname} • ${b.bankName}`;
        }

        return {
          id: r.id,
          name: r.name,
          priority: r.priority,
          allocationType: r.allocationType,
          fixedAmountKobo: r.fixedAmountKobo != null ? Number(r.fixedAmountKobo) : null,
          percentageBps: r.percentageBps ?? null,
          destinationType: r.destinationType,
          destinationWalletId: r.destinationWalletId ?? null,
          destinationBeneficiaryId: r.destinationBeneficiaryId ?? null,
          destinationLabel,
          isActive: r.isActive,
        };
      });

      const plan = calculateSplitAllocation(inputAmountKobo, ruleInputs);

      const splitRunId = uuidv4();
      await tx.insert(splitRuns).values({
        id: splitRunId,
        userId: input.userId,
        triggerType: input.triggerType,
        idempotencyKey: runIdempotencyKey,
        sourceWalletId: collectionWallet.id,
        totalInputKobo: plan.incomingAmountKobo,
        totalAllocatedKobo: plan.totalAllocatedKobo,
        remainderKobo: plan.remainderKobo,
        status: "PROCESSING",
      });

      const pendingExternalLegs: Array<{
        legId: string;
        idempotencyKey: string;
        amountKobo: number;
        destinationLabel: string;
        bankCode: string;
        accountNumber: string;
        accountName: string;
        narration: string;
      }> = [];

      for (const alloc of plan.allocations) {
        const legId = uuidv4();
        const legIdempotencyKey = buildSplitLegIdempotencyKey(splitRunId, alloc.ruleId);

        if (alloc.amountKobo <= 0) {
          await tx.insert(splitLegs).values({
            id: legId,
            splitRunId,
            splitRuleId: alloc.ruleId,
            userId: input.userId,
            idempotencyKey: legIdempotencyKey,
            destinationType: alloc.destinationType,
            destinationWalletId: alloc.destinationWalletId,
            destinationBeneficiaryId: alloc.destinationBeneficiaryId,
            destinationLabel: alloc.destinationLabel,
            amountKobo: 0,
            status: "SUCCEEDED",
            providerReference: "internal:zero_allocation",
            attemptCount: 1,
          });
          continue;
        }

        if (alloc.destinationType === "WALLET") {
          if (!alloc.destinationWalletId || !walletMap.has(alloc.destinationWalletId)) {
            await tx.insert(splitLegs).values({
              id: legId,
              splitRunId,
              splitRuleId: alloc.ruleId,
              userId: input.userId,
              idempotencyKey: legIdempotencyKey,
              destinationType: "WALLET",
              destinationWalletId: alloc.destinationWalletId,
              destinationLabel: alloc.destinationLabel,
              amountKobo: alloc.amountKobo,
              status: "FAILED",
              failureReason: "Destination savings wallet no longer exists",
              attemptCount: 1,
            });
            continue;
          }

          await tx.insert(splitLegs).values({
            id: legId,
            splitRunId,
            splitRuleId: alloc.ruleId,
            userId: input.userId,
            idempotencyKey: legIdempotencyKey,
            destinationType: "WALLET",
            destinationWalletId: alloc.destinationWalletId,
            destinationLabel: alloc.destinationLabel,
            amountKobo: alloc.amountKobo,
            status: "SUCCEEDED",
            providerReference: `internal:${legIdempotencyKey}`,
            attemptCount: 1,
          });

          await transferBetweenWalletsInTx(tx, {
            userId: input.userId,
            fromWalletId: collectionWallet.id,
            toWalletId: alloc.destinationWalletId,
            amountKobo: alloc.amountKobo,
            debitReference: `split_debit:${legIdempotencyKey}`,
            creditReference: `split_credit:${legIdempotencyKey}`,
            description: `Split allocation: ${alloc.ruleName}`,
            splitRunId,
            splitLegId: legId,
          });
        } else {
          const beneficiary = alloc.destinationBeneficiaryId
            ? beneficiaryMap.get(alloc.destinationBeneficiaryId)
            : undefined;

          if (!beneficiary) {
            await tx.insert(splitLegs).values({
              id: legId,
              splitRunId,
              splitRuleId: alloc.ruleId,
              userId: input.userId,
              idempotencyKey: legIdempotencyKey,
              destinationType: "BENEFICIARY",
              destinationBeneficiaryId: alloc.destinationBeneficiaryId,
              destinationLabel: alloc.destinationLabel,
              amountKobo: alloc.amountKobo,
              status: "FAILED",
              failureReason: "Destination beneficiary no longer exists",
              attemptCount: 1,
            });
            continue;
          }

          await tx.insert(splitLegs).values({
            id: legId,
            splitRunId,
            splitRuleId: alloc.ruleId,
            userId: input.userId,
            idempotencyKey: legIdempotencyKey,
            destinationType: "BENEFICIARY",
            destinationBeneficiaryId: beneficiary.id,
            destinationLabel: alloc.destinationLabel,
            amountKobo: alloc.amountKobo,
            status: "PENDING",
            attemptCount: 1,
          });

          // Reserve funds in collection wallet atomically before external transfer call
          await debitWalletInTx(tx, {
            userId: input.userId,
            walletId: collectionWallet.id,
            amountKobo: alloc.amountKobo,
            category: "SPLIT_DEBIT",
            reference: `split_debit:${legIdempotencyKey}:attempt_1`,
            description: `Split payout reservation: ${alloc.ruleName}`,
            splitRunId,
            splitLegId: legId,
            metadata: { beneficiaryId: beneficiary.id },
          });

          pendingExternalLegs.push({
            legId,
            idempotencyKey: legIdempotencyKey,
            amountKobo: alloc.amountKobo,
            destinationLabel: alloc.destinationLabel,
            bankCode: beneficiary.bankCode,
            accountNumber: beneficiary.accountNumber,
            accountName: beneficiary.accountName,
            narration: `PaySplit - ${alloc.ruleName}`,
          });
        }
      }

      return {
        deduplicated: false as const,
        runId: splitRunId,
        sourceWalletId: collectionWallet.id,
        pendingExternalLegs,
      };
    });

    if (reservation.deduplicated) {
      const existing = await this.getRunWithLegs(input.userId, reservation.runId);
      return { deduplicated: true, run: existing };
    }

    // Phase 2: Execute external beneficiary transfers outside DB row lock
    for (const leg of reservation.pendingExternalLegs) {
      let transferResult: {
        providerReference: string;
        status: "SUCCEEDED" | "FAILED";
        failureReason?: string;
      };
      try {
        transferResult = await this.paymentProvider.initiateTransfer({
          idempotencyKey: leg.idempotencyKey,
          amountKobo: leg.amountKobo,
          bankCode: leg.bankCode,
          accountNumber: leg.accountNumber,
          accountName: leg.accountName,
          narration: leg.narration,
        });
      } catch (err) {
        transferResult = {
          providerReference: `err_${uuidv4().slice(0, 8)}`,
          status: "FAILED",
          failureReason: err instanceof Error ? err.message : "Transfer provider error",
        };
      }

      if (transferResult.status === "SUCCEEDED") {
        await this.db
          .update(splitLegs)
          .set({
            status: "SUCCEEDED",
            providerReference: transferResult.providerReference,
            failureReason: null,
          })
          .where(eq(splitLegs.id, leg.legId));
      } else {
        const reason = transferResult.failureReason ?? "External bank transfer failed";
        await this.db.transaction(async (tx) => {
          await creditWalletInTx(tx, {
            userId: input.userId,
            walletId: reservation.sourceWalletId,
            amountKobo: leg.amountKobo,
            category: "REFUND",
            reference: `split_refund:${leg.idempotencyKey}:attempt_1`,
            description: `Refund for failed split leg: ${leg.destinationLabel}`,
            splitRunId: reservation.runId,
            splitLegId: leg.legId,
            metadata: { reason },
          });

          await tx
            .update(splitLegs)
            .set({
              status: "FAILED",
              providerReference: transferResult.providerReference,
              failureReason: reason,
            })
            .where(eq(splitLegs.id, leg.legId));
        });

        await this.hooks.onTransferFailed?.({
          userId: input.userId,
          splitRunId: reservation.runId,
          splitLegId: leg.legId,
          destinationLabel: leg.destinationLabel,
          amountKobo: leg.amountKobo,
          reason,
        });
      }
    }

    // Phase 3: Finalize run status
    const finalized = await this.finalizeRunStatus(input.userId, reservation.runId);
    return { deduplicated: false, run: finalized };
  }

  /**
   * Retries ONLY FAILED legs of a split run — NEVER re-executes SUCCEEDED legs.
   */
  async retryFailedLegs(userId: string, splitRunId: string) {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user || user.kycStatus !== "VERIFIED") {
      throw new ForbiddenError("KYC verification is required to retry payouts", "KYC_NOT_VERIFIED");
    }

    const [run] = await this.db
      .select()
      .from(splitRuns)
      .where(and(eq(splitRuns.id, splitRunId), eq(splitRuns.userId, userId)))
      .limit(1);

    if (!run) {
      throw new NotFoundError("Split run not found");
    }

    const failedLegs = await this.db
      .select()
      .from(splitLegs)
      .where(and(eq(splitLegs.splitRunId, splitRunId), eq(splitLegs.status, "FAILED")));

    if (failedLegs.length === 0) {
      const current = await this.getRunWithLegs(userId, splitRunId);
      return { retriedCount: 0, run: current };
    }

    let retriedCount = 0;

    for (const leg of failedLegs) {
      if (leg.destinationType !== "BENEFICIARY" || !leg.destinationBeneficiaryId) {
        continue;
      }

      const [beneficiary] = await this.db
        .select()
        .from(beneficiaries)
        .where(and(eq(beneficiaries.id, leg.destinationBeneficiaryId), eq(beneficiaries.userId, userId)))
        .limit(1);

      if (!beneficiary) {
        continue;
      }

      const nextAttempt = leg.attemptCount + 1;
      const amountKobo = Number(leg.amountKobo);

      // Re-reserve funds atomically
      await this.db.transaction(async (tx) => {
        const [lockedLeg] = await tx
          .select()
          .from(splitLegs)
          .where(eq(splitLegs.id, leg.id))
          .for("update");

        if (!lockedLeg || lockedLeg.status !== "FAILED") {
          return;
        }

        await debitWalletInTx(tx, {
          userId,
          walletId: run.sourceWalletId,
          amountKobo,
          category: "SPLIT_DEBIT",
          reference: `split_debit:${leg.idempotencyKey}:attempt_${nextAttempt}`,
          description: `Retry #${nextAttempt} payout reservation: ${leg.destinationLabel}`,
          splitRunId,
          splitLegId: leg.id,
        });

        await tx
          .update(splitLegs)
          .set({ status: "PENDING", attemptCount: nextAttempt })
          .where(eq(splitLegs.id, leg.id));
      });

      retriedCount += 1;

      let transferResult: {
        providerReference: string;
        status: "SUCCEEDED" | "FAILED";
        failureReason?: string;
      };
      try {
        transferResult = await this.paymentProvider.initiateTransfer({
          idempotencyKey: leg.idempotencyKey,
          amountKobo,
          bankCode: beneficiary.bankCode,
          accountNumber: beneficiary.accountNumber,
          accountName: beneficiary.accountName,
          narration: `PaySplit Retry - ${leg.destinationLabel}`,
        });
      } catch (err) {
        transferResult = {
          providerReference: `err_${uuidv4().slice(0, 8)}`,
          status: "FAILED",
          failureReason: err instanceof Error ? err.message : "Transfer retry failed",
        };
      }

      if (transferResult.status === "SUCCEEDED") {
        await this.db
          .update(splitLegs)
          .set({
            status: "SUCCEEDED",
            providerReference: transferResult.providerReference,
            failureReason: null,
          })
          .where(eq(splitLegs.id, leg.id));
      } else {
        const reason = transferResult.failureReason ?? "Transfer retry failed";
        await this.db.transaction(async (tx) => {
          await creditWalletInTx(tx, {
            userId,
            walletId: run.sourceWalletId,
            amountKobo,
            category: "REFUND",
            reference: `split_refund:${leg.idempotencyKey}:attempt_${nextAttempt}`,
            description: `Refund for failed retry #${nextAttempt}: ${leg.destinationLabel}`,
            splitRunId,
            splitLegId: leg.id,
            metadata: { reason },
          });

          await tx
            .update(splitLegs)
            .set({
              status: "FAILED",
              providerReference: transferResult.providerReference,
              failureReason: reason,
            })
            .where(eq(splitLegs.id, leg.id));
        });
      }
    }

    const updated = await this.finalizeRunStatus(userId, splitRunId);
    return { retriedCount, run: updated };
  }

  private async finalizeRunStatus(userId: string, splitRunId: string) {
    const legs = await this.db
      .select()
      .from(splitLegs)
      .where(eq(splitLegs.splitRunId, splitRunId));

    const succeededCount = legs.filter((l) => l.status === "SUCCEEDED").length;
    const failedCount = legs.filter((l) => l.status === "FAILED").length;

    let finalStatus: SplitRunStatus = "COMPLETED";
    if (failedCount > 0 && succeededCount > 0) {
      finalStatus = "PARTIAL_FAILURE";
    } else if (failedCount > 0 && succeededCount === 0) {
      finalStatus = "FAILED";
    }

    await this.db
      .update(splitRuns)
      .set({ status: finalStatus, completedAt: new Date() })
      .where(eq(splitRuns.id, splitRunId));

    const fullRun = await this.getRunWithLegs(userId, splitRunId);

    await this.hooks.onSplitCompleted?.({
      userId,
      splitRunId,
      status: finalStatus,
      totalInputKobo: fullRun.totalInputKobo,
      totalAllocatedKobo: fullRun.totalAllocatedKobo,
      remainderKobo: fullRun.remainderKobo,
      succeededCount,
      failedCount,
    });

    return fullRun;
  }

  async listRuns(userId: string) {
    const runs = await this.db
      .select()
      .from(splitRuns)
      .where(eq(splitRuns.userId, userId))
      .orderBy(desc(splitRuns.createdAt))
      .limit(50);

    const allLegs = await this.db
      .select()
      .from(splitLegs)
      .where(eq(splitLegs.userId, userId))
      .orderBy(asc(splitLegs.createdAt));

    const legsByRun = new Map<string, typeof allLegs>();
    for (const leg of allLegs) {
      const list = legsByRun.get(leg.splitRunId) ?? [];
      list.push(leg);
      legsByRun.set(leg.splitRunId, list);
    }

    return runs.map((run) => ({
      id: run.id,
      triggerType: run.triggerType,
      idempotencyKey: run.idempotencyKey,
      sourceWalletId: run.sourceWalletId,
      totalInputKobo: Number(run.totalInputKobo),
      totalAllocatedKobo: Number(run.totalAllocatedKobo),
      remainderKobo: Number(run.remainderKobo),
      status: run.status,
      startedAt: run.startedAt.toISOString(),
      completedAt: run.completedAt ? run.completedAt.toISOString() : null,
      createdAt: run.createdAt.toISOString(),
      legs: (legsByRun.get(run.id) ?? []).map((l) => ({
        id: l.id,
        splitRunId: l.splitRunId,
        splitRuleId: l.splitRuleId ?? null,
        idempotencyKey: l.idempotencyKey,
        destinationType: l.destinationType,
        destinationWalletId: l.destinationWalletId ?? null,
        destinationBeneficiaryId: l.destinationBeneficiaryId ?? null,
        destinationLabel: l.destinationLabel,
        amountKobo: Number(l.amountKobo),
        status: l.status,
        providerReference: l.providerReference ?? null,
        failureReason: l.failureReason ?? null,
        attemptCount: l.attemptCount,
        createdAt: l.createdAt.toISOString(),
      })),
    }));
  }

  async getRunWithLegs(userId: string, splitRunId: string) {
    const [run] = await this.db
      .select()
      .from(splitRuns)
      .where(and(eq(splitRuns.id, splitRunId), eq(splitRuns.userId, userId)))
      .limit(1);

    if (!run) {
      throw new NotFoundError("Split run not found");
    }

    const legs = await this.db
      .select()
      .from(splitLegs)
      .where(eq(splitLegs.splitRunId, run.id))
      .orderBy(asc(splitLegs.createdAt));

    return {
      id: run.id,
      triggerType: run.triggerType,
      idempotencyKey: run.idempotencyKey,
      sourceWalletId: run.sourceWalletId,
      totalInputKobo: Number(run.totalInputKobo),
      totalAllocatedKobo: Number(run.totalAllocatedKobo),
      remainderKobo: Number(run.remainderKobo),
      status: run.status,
      startedAt: run.startedAt.toISOString(),
      completedAt: run.completedAt ? run.completedAt.toISOString() : null,
      createdAt: run.createdAt.toISOString(),
      legs: legs.map((l) => ({
        id: l.id,
        splitRunId: l.splitRunId,
        splitRuleId: l.splitRuleId ?? null,
        idempotencyKey: l.idempotencyKey,
        destinationType: l.destinationType,
        destinationWalletId: l.destinationWalletId ?? null,
        destinationBeneficiaryId: l.destinationBeneficiaryId ?? null,
        destinationLabel: l.destinationLabel,
        amountKobo: Number(l.amountKobo),
        status: l.status,
        providerReference: l.providerReference ?? null,
        failureReason: l.failureReason ?? null,
        attemptCount: l.attemptCount,
        createdAt: l.createdAt.toISOString(),
      })),
    };
  }

  async getReceipt(userId: string, splitRunId: string) {
    const run = await this.getRunWithLegs(userId, splitRunId);
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);

    return {
      receiptNumber: `PS-${run.id.slice(0, 8).toUpperCase()}`,
      generatedAt: new Date().toISOString(),
      accountHolder: user ? `${user.firstName} ${user.lastName}` : "PaySplit User",
      email: user?.email ?? "",
      splitRun: run,
      formatted: {
        totalInput: formatNaira(run.totalInputKobo),
        totalAllocated: formatNaira(run.totalAllocatedKobo),
        remainder: formatNaira(run.remainderKobo),
      },
    };
  }

  async getLedgerStatement(userId: string) {
    const entries = await this.db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.userId, userId))
      .orderBy(desc(ledgerEntries.createdAt))
      .limit(200);

    return entries.map((e) => ({
      id: e.id,
      walletId: e.walletId,
      entryType: e.entryType,
      category: e.category,
      amountKobo: Number(e.amountKobo),
      balanceBeforeKobo: Number(e.balanceBeforeKobo),
      balanceAfterKobo: Number(e.balanceAfterKobo),
      reference: e.reference,
      splitRunId: e.splitRunId ?? null,
      splitLegId: e.splitLegId ?? null,
      description: e.description,
      createdAt: e.createdAt.toISOString(),
    }));
  }
}
