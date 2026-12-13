import cron from "node-cron";
import { and, eq, lte, ne } from "drizzle-orm";
import {
  buildSplitRunIdempotencyKey,
  type PayCycleFrequency,
} from "@paysplit/shared";
import type { Database } from "../../db/client.js";
import { users } from "../../db/schema.js";
import { logger } from "../../lib/logger.js";
import type { SplitEngineService } from "./splitEngine.service.js";

export function computeNextPayCycleDate(
  frequency: PayCycleFrequency,
  fromDate: Date = new Date(),
): Date | null {
  const next = new Date(fromDate.getTime());
  switch (frequency) {
    case "DAILY":
      next.setUTCDate(next.getUTCDate() + 1);
      return next;
    case "WEEKLY":
      next.setUTCDate(next.getUTCDate() + 7);
      return next;
    case "BIWEEKLY":
      next.setUTCDate(next.getUTCDate() + 14);
      return next;
    case "MONTHLY":
      next.setUTCMonth(next.getUTCMonth() + 1);
      return next;
    case "NONE":
    default:
      return null;
  }
}

export async function runDueScheduledSplits(
  db: Database,
  splitEngine: SplitEngineService,
  now: Date = new Date(),
): Promise<{ processed: number; errors: number }> {
  const dueUsers = await db
    .select()
    .from(users)
    .where(
      and(
        eq(users.kycStatus, "VERIFIED"),
        ne(users.payCycleFrequency, "NONE"),
        lte(users.nextPayCycleAt, now),
      ),
    );

  let processed = 0;
  let errors = 0;

  for (const user of dueUsers) {
    const cycleStamp = (user.nextPayCycleAt ?? now).toISOString().slice(0, 16);
    const idempotencyKey = buildSplitRunIdempotencyKey(`cycle_${user.id}`, cycleStamp);

    try {
      await splitEngine.executeSplit({
        userId: user.id,
        triggerType: "SCHEDULED",
        idempotencyKey,
      });
      processed += 1;
    } catch (err) {
      errors += 1;
      logger.warn({ userId: user.id, err }, "Scheduled pay-cycle split skipped or failed");
    }

    const nextCycleAt = computeNextPayCycleDate(user.payCycleFrequency, user.nextPayCycleAt ?? now);
    await db.update(users).set({ nextPayCycleAt: nextCycleAt }).where(eq(users.id, user.id));
  }

  return { processed, errors };
}

export function startPayCycleScheduler(
  db: Database,
  splitEngine: SplitEngineService,
): { stop: () => void } {
  const task = cron.schedule("*/5 * * * *", async () => {
    try {
      const summary = await runDueScheduledSplits(db, splitEngine);
      if (summary.processed > 0 || summary.errors > 0) {
        logger.info(summary, "Scheduled pay-cycle run completed");
      }
    } catch (err) {
      logger.error({ err }, "Pay-cycle scheduler error");
    }
  });

  return {
    stop: () => {
      task.stop();
    },
  };
}
