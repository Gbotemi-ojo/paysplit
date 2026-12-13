import { Router } from "express";
import { eq } from "drizzle-orm";
import { executeSplitSchema, updateScheduleSchema } from "@paysplit/shared";
import type { Database } from "../../db/client.js";
import { users } from "../../db/schema.js";
import { createRequireAuth, type AuthenticatedRequest } from "../../middleware/auth.js";
import { requireVerifiedKyc } from "../../middleware/kycGate.js";
import { validateBody } from "../../middleware/validate.js";
import { computeNextPayCycleDate } from "./scheduler.js";
import type { SplitEngineService } from "./splitEngine.service.js";

export function createSplitRunsRouter(
  db: Database,
  splitEngine: SplitEngineService,
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);
  router.use(requireAuth);

  router.get("/", async (req: AuthenticatedRequest, res, next) => {
    try {
      const runs = await splitEngine.listRuns(req.user!.id);
      res.json({ runs });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id", async (req: AuthenticatedRequest, res, next) => {
    try {
      const run = await splitEngine.getRunWithLegs(req.user!.id, String(req.params.id));
      res.json({ run });
    } catch (err) {
      next(err);
    }
  });

  router.get("/:id/receipt", async (req: AuthenticatedRequest, res, next) => {
    try {
      const receipt = await splitEngine.getReceipt(req.user!.id, String(req.params.id));
      res.json({ receipt });
    } catch (err) {
      next(err);
    }
  });

  // Strictly gated by KYC verification
  router.post(
    "/execute",
    requireVerifiedKyc,
    validateBody(executeSplitSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const result = await splitEngine.executeSplit({
          userId: req.user!.id,
          triggerType: "MANUAL",
          amountKobo: req.body.amountKobo,
          idempotencyKey: req.body.idempotencyKey,
        });
        res.status(result.deduplicated ? 200 : 201).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // Retrying failed legs also strictly requires VERIFIED KYC
  router.post(
    "/:id/retry",
    requireVerifiedKyc,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const result = await splitEngine.retryFailedLegs(req.user!.id, String(req.params.id));
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}

export function createLedgerAndScheduleRouter(
  db: Database,
  splitEngine: SplitEngineService,
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);
  router.use(requireAuth);

  router.get("/ledger/statement", async (req: AuthenticatedRequest, res, next) => {
    try {
      const entries = await splitEngine.getLedgerStatement(req.user!.id);
      res.json({ entries });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    "/schedule",
    validateBody(updateScheduleSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const updates: Partial<typeof users.$inferInsert> = {};
        if (req.body.autoSplitEnabled !== undefined) {
          updates.autoSplitEnabled = req.body.autoSplitEnabled;
        }
        if (req.body.payCycleFrequency !== undefined) {
          updates.payCycleFrequency = req.body.payCycleFrequency;
          updates.nextPayCycleAt =
            req.body.nextPayCycleAt !== undefined
              ? req.body.nextPayCycleAt
                ? new Date(req.body.nextPayCycleAt)
                : null
              : computeNextPayCycleDate(req.body.payCycleFrequency);
        } else if (req.body.nextPayCycleAt !== undefined) {
          updates.nextPayCycleAt = req.body.nextPayCycleAt
            ? new Date(req.body.nextPayCycleAt)
            : null;
        }

        await db.update(users).set(updates).where(eq(users.id, req.user!.id));
        const [updated] = await db
          .select({
            autoSplitEnabled: users.autoSplitEnabled,
            payCycleFrequency: users.payCycleFrequency,
            nextPayCycleAt: users.nextPayCycleAt,
          })
          .from(users)
          .where(eq(users.id, req.user!.id))
          .limit(1);

        res.json({
          schedule: {
            autoSplitEnabled: updated?.autoSplitEnabled ?? false,
            payCycleFrequency: updated?.payCycleFrequency ?? "NONE",
            nextPayCycleAt: updated?.nextPayCycleAt ? updated.nextPayCycleAt.toISOString() : null,
          },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
