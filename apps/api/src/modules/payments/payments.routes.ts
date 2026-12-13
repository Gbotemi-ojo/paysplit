import { Router } from "express";
import { resolveAccountSchema, simulatePayInSchema } from "@paysplit/shared";
import type { Database } from "../../db/client.js";
import { createRequireAuth, type AuthenticatedRequest } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import type { PaymentsService } from "./payments.service.js";

export function createPaymentsRouter(db: Database, paymentsService: PaymentsService): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);

  router.get("/banks", async (_req, res, next) => {
    try {
      const banks = await paymentsService.listBanks();
      res.json({ banks });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/resolve-account",
    requireAuth,
    validateBody(resolveAccountSchema),
    async (req, res, next) => {
      try {
        const account = await paymentsService.resolveAccount(
          req.body.bankCode,
          req.body.accountNumber,
        );
        res.json({ account });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post("/virtual-account", requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const virtualAccount = await paymentsService.provisionVirtualAccount(req.user!.id);
      res.status(201).json({ virtualAccount });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/sandbox/simulate-payin",
    requireAuth,
    validateBody(simulatePayInSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const result = await paymentsService.simulateSandboxPayIn(req.user!.id, req.body);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
