import { eq } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import {
  assertPositiveKobo,
  type LedgerCategory,
} from "@paysplit/shared";
import type { Database } from "../../db/client.js";
import { ledgerEntries, wallets } from "../../db/schema.js";
import { BadRequestError, NotFoundError } from "../../lib/errors.js";

export type DbTx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export interface LedgerMutationInput {
  userId: string;
  walletId: string;
  amountKobo: number;
  category: LedgerCategory;
  reference: string;
  description: string;
  splitRunId?: string | null;
  splitLegId?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface LedgerMutationResult {
  ledgerEntryId: string;
  balanceBeforeKobo: number;
  balanceAfterKobo: number;
}

/**
 * Credits a wallet inside an ACID transaction with row-level FOR UPDATE lock
 * and appends an immutable CREDIT row to ledger_entries.
 */
export async function creditWalletInTx(
  tx: DbTx,
  input: LedgerMutationInput,
): Promise<LedgerMutationResult> {
  assertPositiveKobo(input.amountKobo, "credit amountKobo");

  const [wallet] = await tx
    .select()
    .from(wallets)
    .where(eq(wallets.id, input.walletId))
    .for("update");

  if (!wallet || wallet.userId !== input.userId) {
    throw new NotFoundError("Wallet not found", "WALLET_NOT_FOUND");
  }

  const balanceBeforeKobo = Number(wallet.balanceKobo);
  const balanceAfterKobo = balanceBeforeKobo + input.amountKobo;

  await tx
    .update(wallets)
    .set({ balanceKobo: balanceAfterKobo })
    .where(eq(wallets.id, wallet.id));

  const ledgerEntryId = uuidv4();
  await tx.insert(ledgerEntries).values({
    id: ledgerEntryId,
    userId: input.userId,
    walletId: wallet.id,
    entryType: "CREDIT",
    category: input.category,
    amountKobo: input.amountKobo,
    balanceBeforeKobo,
    balanceAfterKobo,
    reference: input.reference,
    splitRunId: input.splitRunId ?? null,
    splitLegId: input.splitLegId ?? null,
    description: input.description,
    metadata: input.metadata ?? null,
  });

  return { ledgerEntryId, balanceBeforeKobo, balanceAfterKobo };
}

/**
 * Debits a wallet inside an ACID transaction with row-level FOR UPDATE lock,
 * rejecting overdrafts, and appends an immutable DEBIT row to ledger_entries.
 */
export async function debitWalletInTx(
  tx: DbTx,
  input: LedgerMutationInput,
): Promise<LedgerMutationResult> {
  assertPositiveKobo(input.amountKobo, "debit amountKobo");

  const [wallet] = await tx
    .select()
    .from(wallets)
    .where(eq(wallets.id, input.walletId))
    .for("update");

  if (!wallet || wallet.userId !== input.userId) {
    throw new NotFoundError("Wallet not found", "WALLET_NOT_FOUND");
  }

  const balanceBeforeKobo = Number(wallet.balanceKobo);
  if (balanceBeforeKobo < input.amountKobo) {
    throw new BadRequestError(
      "Insufficient wallet balance for this operation",
      "INSUFFICIENT_BALANCE",
      {
        availableKobo: balanceBeforeKobo,
        requiredKobo: input.amountKobo,
      },
    );
  }

  const balanceAfterKobo = balanceBeforeKobo - input.amountKobo;

  await tx
    .update(wallets)
    .set({ balanceKobo: balanceAfterKobo })
    .where(eq(wallets.id, wallet.id));

  const ledgerEntryId = uuidv4();
  await tx.insert(ledgerEntries).values({
    id: ledgerEntryId,
    userId: input.userId,
    walletId: wallet.id,
    entryType: "DEBIT",
    category: input.category,
    amountKobo: input.amountKobo,
    balanceBeforeKobo,
    balanceAfterKobo,
    reference: input.reference,
    splitRunId: input.splitRunId ?? null,
    splitLegId: input.splitLegId ?? null,
    description: input.description,
    metadata: input.metadata ?? null,
  });

  return { ledgerEntryId, balanceBeforeKobo, balanceAfterKobo };
}

/**
 * Performs a deadlock-free double-entry internal wallet-to-wallet transfer
 * (locks wallets in deterministic ID order).
 */
export async function transferBetweenWalletsInTx(
  tx: DbTx,
  input: {
    userId: string;
    fromWalletId: string;
    toWalletId: string;
    amountKobo: number;
    debitReference: string;
    creditReference: string;
    description: string;
    splitRunId?: string | null;
    splitLegId?: string | null;
    metadata?: Record<string, unknown> | null;
  },
): Promise<{ debit: LedgerMutationResult; credit: LedgerMutationResult }> {
  if (input.fromWalletId === input.toWalletId) {
    throw new BadRequestError("Source and destination wallets cannot be identical");
  }

  // Acquire locks in sorted ID order to prevent MySQL deadlocks
  const sortedIds = [input.fromWalletId, input.toWalletId].sort();
  for (const id of sortedIds) {
    await tx.select({ id: wallets.id }).from(wallets).where(eq(wallets.id, id)).for("update");
  }

  const debit = await debitWalletInTx(tx, {
    userId: input.userId,
    walletId: input.fromWalletId,
    amountKobo: input.amountKobo,
    category: "SPLIT_DEBIT",
    reference: input.debitReference,
    description: input.description,
    splitRunId: input.splitRunId,
    splitLegId: input.splitLegId,
    metadata: input.metadata,
  });

  const credit = await creditWalletInTx(tx, {
    userId: input.userId,
    walletId: input.toWalletId,
    amountKobo: input.amountKobo,
    category: "SPLIT_CREDIT",
    reference: input.creditReference,
    description: input.description,
    splitRunId: input.splitRunId,
    splitLegId: input.splitLegId,
    metadata: input.metadata,
  });

  return { debit, credit };
}
