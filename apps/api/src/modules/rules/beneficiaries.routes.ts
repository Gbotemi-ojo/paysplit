import { Router } from "express";
import { and, desc, eq } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import { createBeneficiarySchema, directPayoutSchema } from "@paysplit/shared";
import type { Database } from "../../db/client.js";
import { beneficiaries } from "../../db/schema.js";
import { createRequireAuth, type AuthenticatedRequest } from "../../middleware/auth.js";
import { requireVerifiedKyc } from "../../middleware/kycGate.js";
import { validateBody } from "../../middleware/validate.js";
import { NotFoundError } from "../../lib/errors.js";
import type { PaymentsService } from "../payments/payments.service.js";

function toBeneficiaryDto(b: typeof beneficiaries.$inferSelect) {
  return {
    id: b.id,
    nickname: b.nickname,
    bankCode: b.bankCode,
    bankName: b.bankName,
    accountNumber: b.accountNumber,
    accountName: b.accountName,
    isVerified: b.isVerified,
    createdAt: b.createdAt.toISOString(),
  };
}

export function createBeneficiariesRouter(
  db: Database,
  paymentsService: PaymentsService,
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(db);
  router.use(requireAuth);

  router.get("/", async (req: AuthenticatedRequest, res, next) => {
    try {
      const rows = await db
        .select()
        .from(beneficiaries)
        .where(eq(beneficiaries.userId, req.user!.id))
        .orderBy(desc(beneficiaries.createdAt));

      res.json({ beneficiaries: rows.map(toBeneficiaryDto) });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/",
    validateBody(createBeneficiarySchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const resolved = await paymentsService.resolveAccount(
          req.body.bankCode,
          req.body.accountNumber,
        );
        const id = uuidv4();
        await db.insert(beneficiaries).values({
          id,
          userId: req.user!.id,
          nickname: req.body.nickname,
          bankCode: req.body.bankCode,
          bankName: req.body.bankName || resolved.bankName,
          accountNumber: req.body.accountNumber,
          accountName: req.body.accountName || resolved.accountName,
          isVerified: true,
        });

        const [created] = await db
          .select()
          .from(beneficiaries)
          .where(eq(beneficiaries.id, id))
          .limit(1);

        res.status(201).json({ beneficiary: toBeneficiaryDto(created!) });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete("/:id", async (req: AuthenticatedRequest, res, next) => {
    try {
      const beneficiaryId = String(req.params.id);
      const [existing] = await db
        .select()
        .from(beneficiaries)
        .where(and(eq(beneficiaries.id, beneficiaryId), eq(beneficiaries.userId, req.user!.id)))
        .limit(1);

      if (!existing) {
        throw new NotFoundError("Beneficiary not found");
      }

      await db.delete(beneficiaries).where(eq(beneficiaries.id, existing.id));
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  // External disbursement strictly requires VERIFIED KYC
  router.post(
    "/:id/payout",
    requireVerifiedKyc,
    validateBody(directPayoutSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const beneficiaryId = String(req.params.id);
        const payout = await paymentsService.payoutToBeneficiary(
          req.user!.id,
          beneficiaryId,
          req.body,
        );
        res.status(201).json({ payout });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
