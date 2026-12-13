import { Router } from "express";
import { z } from "zod";
import { nairaToKobo } from "@paysplit/shared";
import type { RawBodyRequest } from "../../app.js";
import { BadRequestError, UnauthorizedError } from "../../lib/errors.js";
import type { PaymentProvider } from "./payment.provider.js";
import type { PaymentsService } from "./payments.service.js";

/**
 * Supports BOTH:
 * 1. Official HePaid webhook envelope:
 *    { id, type: "virtual_account.credited", data: { transaction: { ... }, virtualAccount: { accounts: [...] } } }
 * 2. Flat sandbox test payload:
 *    { event, reference, account_number, amount_kobo, sender_name }
 */
const officialHePaidEventSchema = z.object({
  id: z.string().min(3),
  type: z.string().min(2),
  data: z.record(z.unknown()),
});

const flatWebhookSchema = z.object({
  event: z.string().default("virtual_account.credited"),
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
        (req.headers["hepaid-signature"] as string | undefined) ??
        (req.headers["x-hepaid-signature"] as string | undefined) ??
        (req.headers["x-payload-auth"] as string | undefined);

      const signatureValid = paymentProvider.verifyWebhookSignature(rawBody, signature);
      if (!signatureValid) {
        throw new UnauthorizedError("Invalid webhook signature", "INVALID_WEBHOOK_SIGNATURE");
      }

      // Check official HePaid nested event envelope first
      const officialParsed = officialHePaidEventSchema.safeParse(req.body);
      if (officialParsed.success) {
        const evt = officialParsed.data;
        if (evt.type === "ping") {
          res.status(200).json({ received: true, type: "ping" });
          return;
        }
        if (evt.type !== "virtual_account.credited" && evt.type !== "wallet.credited") {
          res.status(200).json({ received: true, ignored: true, type: evt.type });
          return;
        }

        const txData = evt.data.transaction as
          | {
              reference?: string;
              amount?: number;
              amountPaid?: number;
              fee?: number;
              sender?: { accountName?: string; sessionId?: string };
            }
          | undefined;
        const vaData = evt.data.virtualAccount as
          | {
              accounts?: Array<{ accountNumber?: string }>;
            }
          | undefined;

        const accountNumber = vaData?.accounts?.[0]?.accountNumber;
        const grossAmount = txData?.amountPaid ?? txData?.amount ?? 0;
        const netAmountKobo = Math.max(0, grossAmount - (txData?.fee ?? 0));
        const eventReference = txData?.sender?.sessionId ?? txData?.reference ?? evt.id;

        if (!accountNumber || netAmountKobo <= 0) {
          throw new BadRequestError("Malformed HePaid virtual_account.credited payload");
        }

        const result = await paymentsService.processInboundPayIn({
          provider: paymentProvider.name,
          eventReference,
          eventType: evt.type,
          accountNumber,
          amountKobo: netAmountKobo,
          senderName: txData?.sender?.accountName ?? "Bank Transfer",
          signatureValid: true,
          rawPayload: rawBody,
        });

        res.status(200).json({ received: true, eventReference, ...result });
        return;
      }

      // Flat payload format
      const payload = flatWebhookSchema.parse(req.body);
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
