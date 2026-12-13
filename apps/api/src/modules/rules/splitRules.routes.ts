import { Router } from "express";
import { and, asc, eq } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import {
  calculateSplitAllocation,
  createSplitRuleSchema,
  previewSplitSchema,
  reorderSplitRulesSchema,
  updateSplitRuleSchema,
  validateSplitRuleSet,
  type SplitRuleInput,
} from "@paysplit/shared";
import type { Database } from "../../db/client.js";
import { beneficiaries, splitRules, wallets } from "../../db/schema.js";
import { createRequireAuth, type AuthenticatedRequest } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { BadRequestError, NotFoundError } from "../../lib/errors.js";

async function loadEnrichedRules(db: Database, userId: string) {
  const [ruleRows, walletRows, beneficiaryRows] = await Promise.all([
    db
      .select()
      .from(splitRules)
      .where(eq(splitRules.userId, userId))
      .orderBy(asc(splitRules.priority), asc(splitRules.createdAt)),
    db.select().from(wallets).where(eq(wallets.userId, userId)),
    db.select().from(beneficiaries).where(eq(beneficiaries.userId, userId)),
  ]);

  const walletMap = new Map(walletRows.map((w) => [w.id, w]));
  const beneficiaryMap = new Map(beneficiaryRows.map((b) => [b.id, b]));

  return ruleRows.map((r) => {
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
      createdAt: r.createdAt.toISOString(),
    };
  });
}

async function assertValidDestination(
  db: Database,
  userId: string,
  destinationType: "WALLET" | "BENEFICIARY",
  destinationWalletId?: string | null,
  destinationBeneficiaryId?: string | null,
) {
  if (destinationType === "WALLET") {
    if (!destinationWalletId) {
      throw new BadRequestError("destinationWalletId is required for WALLET destination");
    }
    const [wallet] = await db
      .select()
      .from(wallets)
      .where(and(eq(wallets.id, destinationWalletId), eq(wallets.userId, userId)))
      .limit(1);
    if (!wallet) {
      throw new NotFoundError("Destination wallet not found");
    }
    if (wallet.type === "COLLECTION") {
      throw new BadRequestError("Cannot target the primary COLLECTION wallet as a split destination");
    }
  } else {
    if (!destinationBeneficiaryId) {
      throw new BadRequestError("destinationBeneficiaryId is required for BENEFICIARY destination");
    }
    const [ben] = await db
      .select()
      .from(beneficiaries)
      .where(and(eq(beneficiaries.id, destinationBeneficiaryId), eq(beneficiaries.userId, userId)))
      .limit(1);
    if (!ben) {
      throw new NotFoundError("Destination beneficiary not found");
    }
  }
}

export function createSplitRulesRouter(db: Database): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);
  router.use(requireAuth);

  router.get("/", async (req: AuthenticatedRequest, res, next) => {
    try {
      const rules = await loadEnrichedRules(db, req.user!.id);
      const summary = validateSplitRuleSet(rules);
      res.json({
        rules,
        summary: {
          totalPercentageBps: summary.totalPercentageBps,
          totalFixedKobo: summary.totalFixedKobo,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/",
    validateBody(createSplitRuleSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const userId = req.user!.id;
        await assertValidDestination(
          db,
          userId,
          req.body.destinationType,
          req.body.destinationWalletId,
          req.body.destinationBeneficiaryId,
        );

        const existing = await loadEnrichedRules(db, userId);
        const nextPriority =
          req.body.priority ?? (existing.reduce((m, r) => Math.max(m, r.priority), 0) + 1);

        const id = uuidv4();
        const candidate: SplitRuleInput = {
          id,
          name: req.body.name,
          priority: nextPriority,
          allocationType: req.body.allocationType,
          fixedAmountKobo:
            req.body.allocationType === "FIXED" ? req.body.fixedAmountKobo : null,
          percentageBps:
            req.body.allocationType === "PERCENTAGE" ? req.body.percentageBps : null,
          destinationType: req.body.destinationType,
          destinationWalletId:
            req.body.destinationType === "WALLET" ? req.body.destinationWalletId : null,
          destinationBeneficiaryId:
            req.body.destinationType === "BENEFICIARY" ? req.body.destinationBeneficiaryId : null,
          isActive: req.body.isActive ?? true,
        };

        const check = validateSplitRuleSet([...existing, candidate]);
        if (!check.valid) {
          throw new BadRequestError(check.errors.join("; "), "INVALID_SPLIT_RULE_SET");
        }

        await db.insert(splitRules).values({
          id,
          userId,
          name: candidate.name,
          priority: candidate.priority,
          allocationType: candidate.allocationType,
          fixedAmountKobo: candidate.fixedAmountKobo ?? null,
          percentageBps: candidate.percentageBps ?? null,
          destinationType: candidate.destinationType,
          destinationWalletId: candidate.destinationWalletId ?? null,
          destinationBeneficiaryId: candidate.destinationBeneficiaryId ?? null,
          isActive: candidate.isActive,
        });

        const updated = await loadEnrichedRules(db, userId);
        const created = updated.find((r) => r.id === id);
        res.status(201).json({ rule: created });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    "/:id",
    validateBody(updateSplitRuleSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const userId = req.user!.id;
        const ruleId = String(req.params.id);
        const existingRules = await loadEnrichedRules(db, userId);
        const target = existingRules.find((r) => r.id === ruleId);
        if (!target) {
          throw new NotFoundError("Split rule not found");
        }

        const merged: SplitRuleInput = {
          ...target,
          name: req.body.name ?? target.name,
          priority: req.body.priority ?? target.priority,
          allocationType: req.body.allocationType ?? target.allocationType,
          fixedAmountKobo:
            req.body.fixedAmountKobo !== undefined
              ? req.body.fixedAmountKobo
              : target.fixedAmountKobo,
          percentageBps:
            req.body.percentageBps !== undefined ? req.body.percentageBps : target.percentageBps,
          destinationType: req.body.destinationType ?? target.destinationType,
          destinationWalletId:
            req.body.destinationWalletId !== undefined
              ? req.body.destinationWalletId
              : target.destinationWalletId,
          destinationBeneficiaryId:
            req.body.destinationBeneficiaryId !== undefined
              ? req.body.destinationBeneficiaryId
              : target.destinationBeneficiaryId,
          isActive: req.body.isActive !== undefined ? req.body.isActive : target.isActive,
        };

        await assertValidDestination(
          db,
          userId,
          merged.destinationType,
          merged.destinationWalletId,
          merged.destinationBeneficiaryId,
        );

        const nextSet = existingRules.map((r) => (r.id === ruleId ? merged : r));
        const check = validateSplitRuleSet(nextSet);
        if (!check.valid) {
          throw new BadRequestError(check.errors.join("; "), "INVALID_SPLIT_RULE_SET");
        }

        await db
          .update(splitRules)
          .set({
            name: merged.name,
            priority: merged.priority,
            allocationType: merged.allocationType,
            fixedAmountKobo: merged.allocationType === "FIXED" ? merged.fixedAmountKobo : null,
            percentageBps: merged.allocationType === "PERCENTAGE" ? merged.percentageBps : null,
            destinationType: merged.destinationType,
            destinationWalletId:
              merged.destinationType === "WALLET" ? merged.destinationWalletId : null,
            destinationBeneficiaryId:
              merged.destinationType === "BENEFICIARY" ? merged.destinationBeneficiaryId : null,
            isActive: merged.isActive,
          })
          .where(and(eq(splitRules.id, ruleId), eq(splitRules.userId, userId)));

        const updated = await loadEnrichedRules(db, userId);
        res.json({ rule: updated.find((r) => r.id === ruleId) });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete("/:id", async (req: AuthenticatedRequest, res, next) => {
    try {
      const ruleId = String(req.params.id);
      const [existing] = await db
        .select()
        .from(splitRules)
        .where(and(eq(splitRules.id, ruleId), eq(splitRules.userId, req.user!.id)))
        .limit(1);

      if (!existing) {
        throw new NotFoundError("Split rule not found");
      }

      await db.delete(splitRules).where(eq(splitRules.id, existing.id));
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  router.put(
    "/reorder",
    validateBody(reorderSplitRulesSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const userId = req.user!.id;
        const orderedIds = req.body.orderedIds as string[];
        await db.transaction(async (tx) => {
          for (let i = 0; i < orderedIds.length; i += 1) {
            const id = orderedIds[i]!;
            await tx
              .update(splitRules)
              .set({ priority: i + 1 })
              .where(and(eq(splitRules.id, id), eq(splitRules.userId, userId)));
          }
        });

        const rules = await loadEnrichedRules(db, userId);
        res.json({ rules });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/preview",
    validateBody(previewSplitSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const rules = await loadEnrichedRules(db, req.user!.id);
        const preview = calculateSplitAllocation(req.body.incomingAmountKobo, rules);
        res.json({ preview });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
