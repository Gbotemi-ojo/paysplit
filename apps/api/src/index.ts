import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { getDb } from "./db/client.js";
import { logger } from "./lib/logger.js";
import { startPayCycleScheduler } from "./modules/engine/scheduler.js";
import { SplitEngineService } from "./modules/engine/splitEngine.service.js";
import { createDefaultPaymentProvider } from "./modules/payments/hepaid.provider.js";

const db = getDb();
const paymentProvider = createDefaultPaymentProvider();
const app = createApp({ db, paymentProvider });

const scheduler = env.ENABLE_CRON_SCHEDULER
  ? startPayCycleScheduler(db, new SplitEngineService(db, paymentProvider))
  : null;

const server = app.listen(env.PORT, () => {
  logger.info(
    { port: env.PORT, env: env.NODE_ENV, cronEnabled: env.ENABLE_CRON_SCHEDULER },
    "PaySplit API server listening",
  );
});

const shutdown = (signal: string) => {
  logger.info({ signal }, "Shutting down PaySplit API gracefully");
  scheduler?.stop();
  server.close(() => {
    process.exit(0);
  });
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
