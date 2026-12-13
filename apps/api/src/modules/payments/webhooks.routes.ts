import { Router } from "express";
import { z } from "zod";
import { nairaToKobo } from "@paysplit/shared";
import type { RawBodyRequest } from "../../app.js";
import { UnauthorizedError } from "../../lib/errors.js";
import type { PaymentProvider } from "./payment.provider.js";
import type { PaymentsService } from "./payments.service.js";

const hepaidWebhookPayloadSchema = z.object({
  event: z.string().default("virtual_account.credit"),
  reference: z.string().min(3),
  session_id: z.string().optional(),
  account_number: z.string().min(6),
  amount_kobo: z.number().int().positive().optional(),
  amount: z.union([z.number().positive(), z.string()]).optional(),
  originator_account_name: z.string().optional(),
  sender_name: z.string().optional(),
});

export function createWebhooksRouter(
  paymentProvider: PaymentProvider,
  paymentsService: PaymentsService,
): Router {
  const router = Router();

  router.post("/hepaid", async (req: RawBodyRequest, res, next) => {
    try {
      const rawBody = req.rawBody ?? JSON.stringify(req.body ?? {});
      const signature =
        (req.headers["x-hepaid-signature"] as string | undefined) ??
        (req.headers["x-payload-auth"] as string | undefined);

      const signatureValid = paymentProvider.verifyWebhookSignature(rawBody, signature);
      if (!signatureValid) {
        throw new UnauthorizedError("Invalid webhook signature", "INVALID_WEBHOOK_SIGNATURE");
      }

      const payload = hepaidWebhookPayloadSchema.parse(req.body);
      const eventReference = payload.session_id ?? payload.reference;
      const amountKobo =
        payload.amount_kobo ??
        (payload.amount !== undefined ? nairaToKobo(payload.amount) : 0);

      const senderName =
        payload.sender_name ?? payload.originator_account_name ?? "External Bank Transfer";

      const result = await paymentsService.processInboundPayIn({
        provider: paymentProvider.name,
        eventReference,
        eventType: payload.event,
        accountNumber: payload.account_number,
        amountKobo,
        senderName,
        signatureValid: true,
        rawPayload: rawBody,
      });

      res.status(200).json({
        received: true,
        eventReference,
        ...result,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
