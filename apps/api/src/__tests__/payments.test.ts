import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createApp } from "../app.js";
import { env } from "../config/env.js";
import type { DbConnection } from "../db/client.js";
import { ledgerEntries, wallets } from "../db/schema.js";
import { hmacSha256Hex } from "../lib/crypto.js";
import { HePaidPaymentProvider } from "../modules/payments/hepaid.provider.js";
import { createAuthenticatedAgent, initTestDb, resetTestDb } from "./testHelpers.js";

describe("Payments, Webhooks & Double-Entry Ledger integration tests", () => {
  let conn: DbConnection;

  beforeAll(async () => {
    conn = await initTestDb();
  });

  beforeEach(async () => {
    await resetTestDb(conn);
  });

  afterAll(async () => {
    await conn.pool.end();
  });

  it("provisions a virtual collection account, rejects forged webhook signatures, and deduplicates replayed webhooks", async () => {
    const provider = new HePaidPaymentProvider({
      secretKey: "",
      webhookSecret: env.HEPAID_WEBHOOK_SECRET,
    });
    const app = createApp({ db: conn.db, paymentProvider: provider });

    const { agent, res: signupRes } = await createAuthenticatedAgent(app, {
      email: "webhook@paysplit.ng",
    });
    const userId = signupRes.body.user.id as string;

    // Provision virtual account (idempotent on second call)
    const va1 = await agent.post("/api/v1/payments/virtual-account");
    expect(va1.status).toBe(201);
    expect(va1.body.virtualAccount.accountNumber).toMatch(/^\d{10}$/);

    const va2 = await agent.post("/api/v1/payments/virtual-account");
    expect(va2.body.virtualAccount.accountNumber).toBe(va1.body.virtualAccount.accountNumber);

    const payloadObj = {
      event: "virtual_account.credit",
      reference: "hp_evt_salary_dec_2026",
      account_number: va1.body.virtualAccount.accountNumber,
      amount_kobo: 50_000_000, // ₦500,000
      sender_name: "Paystack Payroll",
    };
    const rawPayload = JSON.stringify(payloadObj);

    // Forged signature must be rejected 401
    const badSigRes = await request(app)
      .post("/api/v1/webhooks/hepaid")
      .set("Content-Type", "application/json")
      .set("x-hepaid-signature", "invalid_signature")
      .send(rawPayload);
    expect(badSigRes.status).toBe(401);

    // Valid HMAC-SHA256 signature credits wallet once
    const validSig = hmacSha256Hex(env.HEPAID_WEBHOOK_SECRET, rawPayload);
    const firstWebhook = await request(app)
      .post("/api/v1/webhooks/hepaid")
      .set("Content-Type", "application/json")
      .set("x-hepaid-signature", validSig)
      .send(rawPayload);
    expect(firstWebhook.status).toBe(200);
    expect(firstWebhook.body.deduplicated).toBe(false);
    expect(firstWebhook.body.balanceAfterKobo).toBe(50_000_000);

    // Replayed identical webhook MUST deduplicate and NOT credit twice
    const replayWebhook = await request(app)
      .post("/api/v1/webhooks/hepaid")
      .set("Content-Type", "application/json")
      .set("x-hepaid-signature", validSig)
      .send(rawPayload);
    expect(replayWebhook.status).toBe(200);
    expect(replayWebhook.body.deduplicated).toBe(true);

    // Verify MySQL wallet balance and immutable ledger consistency
    const [wallet] = await conn.db.select().from(wallets).where(eq(wallets.userId, userId));
    expect(wallet?.balanceKobo).toBe(50_000_000);

    const entries = await conn.db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.userId, userId));
    expect(entries).toHaveLength(1);
    expect(entries[0]?.entryType).toBe("CREDIT");
    expect(entries[0]?.balanceBeforeKobo).toBe(0);
    expect(entries[0]?.balanceAfterKobo).toBe(50_000_000);
    expect(entries[0]?.amountKobo).toBe(50_000_000);
  });

  it("supports bank listing, account resolution, and sandbox salary pay-in simulator", async () => {
    const app = createApp({ db: conn.db });
    const { agent } = await createAuthenticatedAgent(app, { email: "sim@paysplit.ng" });

    const banksRes = await agent.get("/api/v1/payments/banks");
    expect(banksRes.status).toBe(200);
    expect(banksRes.body.banks.length).toBeGreaterThanOrEqual(10);

    const resolveRes = await agent
      .post("/api/v1/payments/resolve-account")
      .send({ bankCode: "058", accountNumber: "0123456789" });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.account.accountName).toBeTruthy();

    const simRes = await agent
      .post("/api/v1/payments/sandbox/simulate-payin")
      .send({ amountKobo: 25_000_000, senderName: "Employer Inc" });
    expect(simRes.status).toBe(201);
    expect(simRes.body.balanceAfterKobo).toBe(25_000_000);
  });
});
