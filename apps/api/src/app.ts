import express, { type Express, type Request } from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import { pinoHttp } from "pino-http";
import { env } from "./config/env.js";
import { getDb, type Database } from "./db/client.js";
import { logger } from "./lib/logger.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { createAuthRouter } from "./modules/auth/auth.routes.js";
import { DojahKycProvider } from "./modules/kyc/dojah.provider.js";
import type { KycProvider } from "./modules/kyc/kyc.provider.js";
import { createKycRouter } from "./modules/kyc/kyc.routes.js";
import { createDefaultPaymentProvider } from "./modules/payments/hepaid.provider.js";
import type { PaymentProvider } from "./modules/payments/payment.provider.js";
import { PaymentsService } from "./modules/payments/payments.service.js";
import { createPaymentsRouter } from "./modules/payments/payments.routes.js";
import { createWebhooksRouter } from "./modules/payments/webhooks.routes.js";
import { createWalletsRouter } from "./modules/rules/wallets.routes.js";
import { createBeneficiariesRouter } from "./modules/rules/beneficiaries.routes.js";
import { createSplitRulesRouter } from "./modules/rules/splitRules.routes.js";
import { SplitEngineService } from "./modules/engine/splitEngine.service.js";
import {
  createLedgerAndScheduleRouter,
  createSplitRunsRouter,
} from "./modules/engine/splitRuns.routes.js";
import { buildSplitRunIdempotencyKey } from "@paysplit/shared";

export interface RawBodyRequest extends Request {
  rawBody?: string;
}

export interface AppDependencies {
  db?: Database;
  kycProvider?: KycProvider;
  paymentProvider?: PaymentProvider;
}

export function createApp(deps: AppDependencies = {}): Express {
  const db = deps.db ?? getDb();
  const kycProvider = deps.kycProvider ?? new DojahKycProvider();
  const paymentProvider = deps.paymentProvider ?? createDefaultPaymentProvider();
  const splitEngine = new SplitEngineService(db, paymentProvider);
  const paymentsService = new PaymentsService(db, paymentProvider, async (event) => {
    const shouldAutoSplit =
      (event.forceAutoSplit ?? event.autoSplitEnabled) && event.kycStatus === "VERIFIED";
    if (!shouldAutoSplit) return;
    try {
      await splitEngine.executeSplit({
        userId: event.userId,
        triggerType: "AUTO_PAYIN",
        amountKobo: event.amountKobo,
        idempotencyKey: buildSplitRunIdempotencyKey("payin", event.reference),
      });
    } catch (err) {
      logger.warn({ err, userId: event.userId, ref: event.reference }, "Auto-split skipped");
    }
  });
  const app = express();

  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(
    cors({
      origin: [env.APP_URL, "http://localhost:5173", "http://127.0.0.1:5173"],
      credentials: true,
    }),
  );

  if (env.NODE_ENV !== "test") {
    app.use(pinoHttp({ logger }));
    app.use(
      "/api/",
      rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 300,
        standardHeaders: true,
        legacyHeaders: false,
      }),
    );
  }

  app.use(
    express.json({
      limit: "5mb",
      verify: (req, _res, buf) => {
        (req as RawBodyRequest).rawBody = buf.toString("utf8");
      },
    }),
  );
  app.use(cookieParser());

  app.get("/api/v1/health", (_req, res) => {
    res.json({
      status: "ok",
      service: "paysplit-api",
      environment: env.NODE_ENV,
      timestamp: new Date().toISOString(),
    });
  });

  app.use("/api/v1/auth", createAuthRouter(db));
  app.use("/api/v1/kyc", createKycRouter(db, kycProvider));
  app.use("/api/v1/payments", createPaymentsRouter(db, paymentsService));
  app.use("/api/v1/webhooks", createWebhooksRouter(paymentProvider, paymentsService));
  app.use("/api/v1/wallets", createWalletsRouter(db));
  app.use("/api/v1/beneficiaries", createBeneficiariesRouter(db, paymentsService));
  app.use("/api/v1/split-rules", createSplitRulesRouter(db));
  app.use("/api/v1/split-runs", createSplitRunsRouter(db, splitEngine));
  app.use("/api/v1", createLedgerAndScheduleRouter(db, splitEngine));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
