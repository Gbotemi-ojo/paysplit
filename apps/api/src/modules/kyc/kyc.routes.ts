import { Router } from "express";
import {
  livenessSchema,
  submitKycSchema,
  verifyBvnSchema,
  verifyNinSchema,
} from "@paysplit/shared";
import type { Database } from "../../db/client.js";
import { createRequireAuth, type AuthenticatedRequest } from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import type { KycProvider } from "./kyc.provider.js";
import { KycService, type OnKycStatusChanged } from "./kyc.service.js";

export function createKycRouter(
  db: Database,
  provider: KycProvider,
  onKycStatusChanged?: OnKycStatusChanged,
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);
  const kycService = new KycService(db, provider, onKycStatusChanged);

  router.use(requireAuth);

  router.get("/status", async (req: AuthenticatedRequest, res, next) => {
    try {
      const data = await kycService.getStatus(req.user!.id);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  router.get("/widget-config", (_req, res) => {
    res.json({ widget: kycService.getWidgetConfig() });
  });

  router.post("/verify-nin", validateBody(verifyNinSchema), async (req: AuthenticatedRequest, res, next) => {
    try {
      const result = await kycService.verifyNin(req.user!.id, req.body);
      res.json({ verification: result });
    } catch (err) {
      next(err);
    }
  });

  router.post("/verify-bvn", validateBody(verifyBvnSchema), async (req: AuthenticatedRequest, res, next) => {
    try {
      const result = await kycService.verifyBvn(req.user!.id, req.body);
      res.json({ verification: result });
    } catch (err) {
      next(err);
    }
  });

  router.post("/liveness", validateBody(livenessSchema), async (req: AuthenticatedRequest, res, next) => {
    try {
      const result = await kycService.checkLiveness(req.user!.id, req.body.image);
      res.json({ liveness: result });
    } catch (err) {
      next(err);
    }
  });

  router.post("/submit", validateBody(submitKycSchema), async (req: AuthenticatedRequest, res, next) => {
    try {
      const result = await kycService.submitFullKyc(req.user!.id, req.body);
      res.json({ verification: result });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
