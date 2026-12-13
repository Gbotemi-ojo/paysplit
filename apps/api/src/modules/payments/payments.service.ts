import { and, eq } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import { assertPositiveKobo } from "@paysplit/shared";
import type { Database } from "../../db/client.js";
import { beneficiaries, users, wallets, webhookEvents } from "../../db/schema.js";
import { sha256Hex } from "../../lib/crypto.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { creditWalletInTx, debitWalletInTx } from "./ledger.service.js";
import type { PaymentProvider } from "./payment.provider.js";

export interface PayInReceivedEvent {
  userId: string;
  walletId: string;
  amountKobo: number;
  reference: string;
  senderName: string;
  autoSplitEnabled: boolean;
  kycStatus: string;
  forceAutoSplit?: boolean;
}

export type OnPayInReceived = (event: PayInReceivedEvent) => Promise<void> | void;

export class PaymentsService {
  constructor(
    private readonly db: Database,
    private readonly provider: PaymentProvider,
    private readonly onPayInReceived?: OnPayInReceived,
  ) {}

  listBanks() {
    return this.provider.listBanks();
  }

  resolveAccount(bankCode: string, accountNumber: string) {
    return this.provider.resolveAccount(bankCode, accountNumber);
  }

  async provisionVirtualAccount(userId: string) {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) {
      throw new NotFoundError("User not found");
    }

    if (user.virtualAccountNumber && user.virtualAccountBank) {
      return {
        accountNumber: user.virtualAccountNumber,
        bankName: user.virtualAccountBank,
        accountName: user.virtualAccountName ?? `${user.firstName} ${user.lastName}`,
        reference: user.virtualAccountRef ?? "",
      };
    }

    const va = await this.provider.createVirtualAccount({
      userId: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
    });

    await this.db
      .update(users)
      .set({
        virtualAccountNumber: va.accountNumber,
        virtualAccountBank: va.bankName,
        virtualAccountName: va.accountName,
        virtualAccountRef: va.reference,
      })
      .where(eq(users.id, user.id));

    return va;
  }

  async processInboundPayIn(input: {
    provider: string;
    eventReference: string;
    eventType: string;
    accountNumber: string;
    amountKobo: number;
    senderName: string;
    signatureValid: boolean;
    rawPayload: string;
    forceAutoSplit?: boolean;
  }) {
    assertPositiveKobo(input.amountKobo, "pay-in amountKobo");
    const payloadHash = sha256Hex(input.rawPayload);

    const txResult = await this.db.transaction(async (tx) => {
      // Idempotency deduplication check with row lock / unique insert
      const existing = await tx
        .select({ id: webhookEvents.id, status: webhookEvents.status })
        .from(webhookEvents)
        .where(
          and(
            eq(webhookEvents.provider, input.provider),
            eq(webhookEvents.eventReference, input.eventReference),
          ),
        )
        .for("update");

      if (existing.length > 0) {
        return { deduplicated: true as const };
      }

      const [user] = await tx
        .select()
        .from(users)
        .where(eq(users.virtualAccountNumber, input.accountNumber))
        .limit(1);

      if (!user) {
        await tx.insert(webhookEvents).values({
          id: uuidv4(),
          provider: input.provider,
          eventReference: input.eventReference,
          eventType: input.eventType,
          signatureValid: input.signatureValid,
          payloadHash,
          status: "IGNORED",
          processedAt: new Date(),
        });
        return { deduplicated: false as const, ignored: true as const };
      }

      const [collectionWallet] = await tx
        .select()
        .from(wallets)
        .where(and(eq(wallets.userId, user.id), eq(wallets.type, "COLLECTION")))
        .limit(1);

      if (!collectionWallet) {
        throw new NotFoundError("Primary collection wallet not found");
      }

      await tx.insert(webhookEvents).values({
        id: uuidv4(),
        provider: input.provider,
        eventReference: input.eventReference,
        eventType: input.eventType,
        signatureValid: input.signatureValid,
        payloadHash,
        status: "PROCESSED",
        processedAt: new Date(),
      });

      const credit = await creditWalletInTx(tx, {
        userId: user.id,
        walletId: collectionWallet.id,
        amountKobo: input.amountKobo,
        category: "PAYIN",
        reference: `payin:${input.provider}:${input.eventReference}`,
        description: `Salary pay-in from ${input.senderName}`,
        metadata: {
          provider: input.provider,
          eventReference: input.eventReference,
          senderName: input.senderName,
          accountNumber: input.accountNumber,
        },
      });

      return {
        deduplicated: false as const,
        ignored: false as const,
        userId: user.id,
        walletId: collectionWallet.id,
        balanceAfterKobo: credit.balanceAfterKobo,
        ledgerEntryId: credit.ledgerEntryId,
        autoSplitEnabled: user.autoSplitEnabled,
        kycStatus: user.kycStatus,
      };
    });

    if (!txResult.deduplicated && !txResult.ignored) {
      await this.onPayInReceived?.({
        userId: txResult.userId,
        walletId: txResult.walletId,
        amountKobo: input.amountKobo,
        reference: input.eventReference,
        senderName: input.senderName,
        autoSplitEnabled: txResult.autoSplitEnabled,
        kycStatus: txResult.kycStatus,
        forceAutoSplit: input.forceAutoSplit,
      });
    }

    return txResult;
  }

  async simulateSandboxPayIn(
    userId: string,
    input: {
      amountKobo: number;
      senderName: string;
      reference?: string;
      triggerAutoSplit?: boolean;
    },
  ) {
    const va = await this.provisionVirtualAccount(userId);
    const eventReference = input.reference ?? `sbx_payin_${uuidv4()}`;
    const payload = JSON.stringify({
      event: "virtual_account.credit",
      reference: eventReference,
      account_number: va.accountNumber,
      amount_kobo: input.amountKobo,
      sender_name: input.senderName,
    });

    const result = await this.processInboundPayIn({
      provider: this.provider.name,
      eventReference,
      eventType: "virtual_account.credit",
      accountNumber: va.accountNumber,
      amountKobo: input.amountKobo,
      senderName: input.senderName,
      signatureValid: true,
      rawPayload: payload,
      forceAutoSplit: input.triggerAutoSplit,
    });

    return {
      reference: eventReference,
      virtualAccount: va,
      ...result,
    };
  }

  async payoutToBeneficiary(
    userId: string,
    beneficiaryId: string,
    input: { amountKobo: number; narration: string; idempotencyKey?: string },
  ) {
    assertPositiveKobo(input.amountKobo, "payout amountKobo");

    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user || user.kycStatus !== "VERIFIED") {
      throw new ForbiddenError(
        "KYC verification is required before disbursing funds",
        "KYC_NOT_VERIFIED",
      );
    }

    const [beneficiary] = await this.db
      .select()
      .from(beneficiaries)
      .where(and(eq(beneficiaries.id, beneficiaryId), eq(beneficiaries.userId, userId)))
      .limit(1);

    if (!beneficiary) {
      throw new NotFoundError("Beneficiary not found", "BENEFICIARY_NOT_FOUND");
    }

    const [collectionWallet] = await this.db
      .select()
      .from(wallets)
      .where(and(eq(wallets.userId, userId), eq(wallets.type, "COLLECTION")))
      .limit(1);

    if (!collectionWallet) {
      throw new NotFoundError("Collection wallet not found");
    }

    const key = input.idempotencyKey ?? `payout:${userId}:${beneficiaryId}:${uuidv4()}`;

    // Step 1: Reserve funds inside ACID transaction with FOR UPDATE lock
    const debit = await this.db.transaction(async (tx) =>
      debitWalletInTx(tx, {
        userId,
        walletId: collectionWallet.id,
        amountKobo: input.amountKobo,
        category: "PAYOUT",
        reference: `payout:${key}`,
        description: `Payout to ${beneficiary.nickname} (${beneficiary.bankName})`,
        metadata: {
          beneficiaryId: beneficiary.id,
          accountNumber: beneficiary.accountNumber,
          bankCode: beneficiary.bankCode,
        },
      }),
    );

    // Step 2: Execute external bank transfer with deterministic idempotencyKey
    const transfer = await this.provider.initiateTransfer({
      idempotencyKey: key,
      amountKobo: input.amountKobo,
      bankCode: beneficiary.bankCode,
      accountNumber: beneficiary.accountNumber,
      accountName: beneficiary.accountName,
      narration: input.narration,
    });

    if (transfer.status === "FAILED") {
      // Compensating refund ledger entry
      await this.db.transaction(async (tx) =>
        creditWalletInTx(tx, {
          userId,
          walletId: collectionWallet.id,
          amountKobo: input.amountKobo,
          category: "REFUND",
          reference: `refund:${key}`,
          description: `Refund for failed payout to ${beneficiary.nickname}`,
          metadata: { reason: transfer.failureReason ?? "Transfer failed" },
        }),
      );
      throw new BadRequestError(
        transfer.failureReason ?? "Beneficiary bank payout failed",
        "PAYOUT_FAILED",
      );
    }

    return {
      idempotencyKey: key,
      providerReference: transfer.providerReference,
      amountKobo: input.amountKobo,
      balanceAfterKobo: debit.balanceAfterKobo,
      beneficiary: {
        id: beneficiary.id,
        nickname: beneficiary.nickname,
        accountName: beneficiary.accountName,
        accountNumber: beneficiary.accountNumber,
        bankName: beneficiary.bankName,
      },
    };
  }
}
