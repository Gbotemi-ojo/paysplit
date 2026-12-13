import { Router } from "express";
import { and, asc, desc, eq } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import { z } from "zod";
import { createWalletSchema, updateWalletSchema } from "@paysplit/shared";
import type { Database } from "../../db/client.js";
import { wallets } from "../../db/schema.js";
import { createRequireAuth, type AuthenticatedRequest } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { BadRequestError, NotFoundError } from "../../lib/errors.js";
import { transferBetweenWalletsInTx } from "../payments/ledger.service.js";

const withdrawWalletSchema = z.object({
  amountKobo: z.number().int().positive("Withdrawal amount must be positive"),
});

function toWalletDto(w: typeof wallets.$inferSelect) {
  return {
    id: w.id,
    name: w.name,
    type: w.type,
    currency: w.currency,
    balanceKobo: Number(w.balanceKobo),
    targetAmountKobo: w.targetAmountKobo != null ? Number(w.targetAmountKobo) : null,
    isPrimary: w.isPrimary,
    createdAt: w.createdAt.toISOString(),
  };
}

export function createWalletsRouter(db: Database): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);
  router.use(requireAuth);

  router.get("/", async (req: AuthenticatedRequest, res, next) => {
    try {
      const rows = await db
        .select()
        .from(wallets)
        .where(eq(wallets.userId, req.user!.id))
        .orderBy(desc(wallets.isPrimary), asc(wallets.createdAt));

      res.json({ wallets: rows.map(toWalletDto) });
    } catch (err) {
      next(err);
    }
  });

  router.post("/", validateBody(createWalletSchema), async (req: AuthenticatedRequest, res, next) => {
    try {
      const id = uuidv4();
      await db.insert(wallets).values({
        id,
        userId: req.user!.id,
        name: req.body.name,
        type: "SAVINGS",
        currency: "NGN",
        balanceKobo: 0,
        targetAmountKobo: req.body.targetAmountKobo ?? null,
        isPrimary: false,
      });

      const [created] = await db.select().from(wallets).where(eq(wallets.id, id)).limit(1);
      res.status(201).json({ wallet: toWalletDto(created!) });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/:id", validateBody(updateWalletSchema), async (req: AuthenticatedRequest, res, next) => {
    try {
      const walletId = String(req.params.id);
      const [existing] = await db
        .select()
        .from(wallets)
        .where(and(eq(wallets.id, walletId), eq(wallets.userId, req.user!.id)))
        .limit(1);

      if (!existing) {
        throw new NotFoundError("Wallet not found");
      }

      await db
        .update(wallets)
        .set({
          ...(req.body.name !== undefined ? { name: req.body.name } : {}),
          ...(req.body.targetAmountKobo !== undefined
            ? { targetAmountKobo: req.body.targetAmountKobo }
            : {}),
        })
        .where(eq(wallets.id, existing.id));

      const [updated] = await db.select().from(wallets).where(eq(wallets.id, existing.id)).limit(1);
      res.json({ wallet: toWalletDto(updated!) });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/:id", async (req: AuthenticatedRequest, res, next) => {
    try {
      const walletId = String(req.params.id);
      const [existing] = await db
        .select()
        .from(wallets)
        .where(and(eq(wallets.id, walletId), eq(wallets.userId, req.user!.id)))
        .limit(1);

      if (!existing) {
        throw new NotFoundError("Wallet not found");
      }
      if (existing.isPrimary || existing.type === "COLLECTION") {
        throw new BadRequestError("Primary collection wallet cannot be deleted");
      }
      if (Number(existing.balanceKobo) > 0) {
        throw new BadRequestError("Cannot delete a savings wallet with a non-zero balance");
      }

      await db.delete(wallets).where(eq(wallets.id, existing.id));
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  // Move funds from a SAVINGS wallet back to the primary COLLECTION wallet (double-entry ACID)
  router.post(
    "/:id/withdraw",
    validateBody(withdrawWalletSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const userId = req.user!.id;
        const walletId = String(req.params.id);
        const amountKobo = req.body.amountKobo as number;

        const [source] = await db
          .select()
          .from(wallets)
          .where(and(eq(wallets.id, walletId), eq(wallets.userId, userId)))
          .limit(1);

        if (!source) {
          throw new NotFoundError("Wallet not found");
        }
        if (source.type !== "SAVINGS") {
          throw new BadRequestError("Only savings wallets can withdraw to the collection wallet");
        }

        const [collection] = await db
          .select()
          .from(wallets)
          .where(and(eq(wallets.userId, userId), eq(wallets.type, "COLLECTION")))
          .limit(1);

        if (!collection) {
          throw new NotFoundError("Primary collection wallet not found");
        }

        const ref = uuidv4();
        const result = await db.transaction(async (tx) =>
          transferBetweenWalletsInTx(tx, {
            userId,
            fromWalletId: source.id,
            toWalletId: collection.id,
            amountKobo,
            debitReference: `wallet_withdraw_debit:${ref}`,
            creditReference: `wallet_withdraw_credit:${ref}`,
            description: `Withdrawal from ${source.name} to Salary Collection Wallet`,
          }),
        );

        res.json({
          withdrawnKobo: amountKobo,
          savingsBalanceAfterKobo: result.debit.balanceAfterKobo,
          collectionBalanceAfterKobo: result.credit.balanceAfterKobo,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
