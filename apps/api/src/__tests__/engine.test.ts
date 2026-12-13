import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createApp } from "../app.js";
import type { DbConnection } from "../db/client.js";
import { users, wallets } from "../db/schema.js";
import { HePaidPaymentProvider } from "../modules/payments/hepaid.provider.js";
import type { PaymentProvider, TransferRequest, TransferResult } from "../modules/payments/payment.provider.js";
import { createAuthenticatedAgent, initTestDb, resetTestDb } from "./testHelpers.js";

describe("Split Execution Engine — KYC gate, Partial Failure Retry, Idempotency & Concurrency", () => {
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

  it("allows unverified users to configure wallets/beneficiaries/rules, but blocks split execution and payouts with 403", async () => {
    const app = createApp({ db: conn.db });
    const { agent } = await createAuthenticatedAgent(app, { email: "gate@paysplit.ng" });

    // Unverified user CAN create savings wallet, beneficiary, and split rule
    const walletRes = await agent
      .post("/api/v1/wallets")
      .send({ name: "House Rent", targetAmountKobo: 120_000_000 });
    expect(walletRes.status).toBe(201);

    const benRes = await agent.post("/api/v1/beneficiaries").send({
      nickname: "Mom",
      bankCode: "058",
      bankName: "GTBank",
      accountNumber: "0123456789",
    });
    expect(benRes.status).toBe(201);

    const ruleRes = await agent.post("/api/v1/split-rules").send({
      name: "Rent 25%",
      allocationType: "PERCENTAGE",
      percentageBps: 2500,
      destinationType: "WALLET",
      destinationWalletId: walletRes.body.wallet.id,
    });
    expect(ruleRes.status).toBe(201);

    // Simulate incoming salary
    await agent
      .post("/api/v1/payments/sandbox/simulate-payin")
      .send({ amountKobo: 40_000_000, senderName: "Employer" });

    // Unverified user MUST be rejected 403 on split execution & direct payout
    const execRes = await agent.post("/api/v1/split-runs/execute").send({});
    expect(execRes.status).toBe(403);
    expect(execRes.body.error.code).toBe("KYC_NOT_VERIFIED");

    const payoutRes = await agent
      .post(`/api/v1/beneficiaries/${benRes.body.beneficiary.id}/payout`)
      .send({ amountKobo: 5_000_000, narration: "Family upkeep" });
    expect(payoutRes.status).toBe(403);
    expect(payoutRes.body.error.code).toBe("KYC_NOT_VERIFIED");
  });

  it("handles partial failure on 1 of 2 external transfers and retries ONLY the failed leg without re-paying succeeded legs", async () => {
    const baseProvider = new HePaidPaymentProvider({ secretKey: "" });
    let failNextSecondBeneficiary = true;
    const transferCalls: TransferRequest[] = [];

    const flakyProvider: PaymentProvider = {
      name: "hepaid",
      listBanks: () => baseProvider.listBanks(),
      resolveAccount: (b, a) => baseProvider.resolveAccount(b, a),
      createVirtualAccount: (i) => baseProvider.createVirtualAccount(i),
      verifyWebhookSignature: (raw, sig) => baseProvider.verifyWebhookSignature(raw, sig),
      initiateTransfer: vi.fn(async (req: TransferRequest): Promise<TransferResult> => {
        transferCalls.push(req);
        if (req.accountNumber === "0987654321" && failNextSecondBeneficiary) {
          failNextSecondBeneficiary = false;
          return {
            providerReference: "hp_fail_timeout",
            status: "FAILED",
            failureReason: "Upstream bank NIP timeout",
          };
        }
        return baseProvider.initiateTransfer(req);
      }),
    };

    const app = createApp({ db: conn.db, paymentProvider: flakyProvider });
    const { agent, res: signupRes } = await createAuthenticatedAgent(app, {
      email: "partial@paysplit.ng",
    });
    const userId = signupRes.body.user.id as string;

    // Mark user VERIFIED
    await conn.db.update(users).set({ kycStatus: "VERIFIED" }).where(eq(users.id, userId));

    const savingsWallet = await agent.post("/api/v1/wallets").send({ name: "Emergency Fund" });
    const ben1 = await agent.post("/api/v1/beneficiaries").send({
      nickname: "Landlord",
      bankCode: "058",
      bankName: "GTBank",
      accountNumber: "0123456789",
    });
    const ben2 = await agent.post("/api/v1/beneficiaries").send({
      nickname: "Mom",
      bankCode: "044",
      bankName: "Access Bank",
      accountNumber: "0987654321",
    });

    // Rules on ₦100,000 (10,000,000 kobo):
    // 1) Fixed ₦20,000 -> Emergency Fund wallet
    // 2) Fixed ₦30,000 -> Landlord (succeeds)
    // 3) 25% (₦25,000) -> Mom (fails on attempt 1, succeeds on retry)
    // Remainder: ₦25,000 stays in Collection wallet
    await agent.post("/api/v1/split-rules").send({
      name: "Emergency",
      priority: 1,
      allocationType: "FIXED",
      fixedAmountKobo: 2_000_000,
      destinationType: "WALLET",
      destinationWalletId: savingsWallet.body.wallet.id,
    });
    await agent.post("/api/v1/split-rules").send({
      name: "Rent",
      priority: 2,
      allocationType: "FIXED",
      fixedAmountKobo: 3_000_000,
      destinationType: "BENEFICIARY",
      destinationBeneficiaryId: ben1.body.beneficiary.id,
    });
    await agent.post("/api/v1/split-rules").send({
      name: "Family",
      priority: 3,
      allocationType: "PERCENTAGE",
      percentageBps: 2500,
      destinationType: "BENEFICIARY",
      destinationBeneficiaryId: ben2.body.beneficiary.id,
    });

    await agent
      .post("/api/v1/payments/sandbox/simulate-payin")
      .send({ amountKobo: 10_000_000, senderName: "Employer Ltd" });

    // Execute split with explicit idempotency key
    const runRes = await agent
      .post("/api/v1/split-runs/execute")
      .send({ idempotencyKey: "split_run:dec2026:cycle1" });

    expect(runRes.status).toBe(201);
    expect(runRes.body.run.status).toBe("PARTIAL_FAILURE");
    expect(runRes.body.run.remainderKobo).toBe(2_500_000);
    expect(transferCalls).toHaveLength(2);

    // Failed leg (₦25,000) was refunded to Collection wallet -> Collection wallet has ₦25k remainder + ₦25k refund = ₦50k
    const walletsAfterFail = await conn.db
      .select()
      .from(wallets)
      .where(eq(wallets.userId, userId));
    const collectionAfterFail = walletsAfterFail.find((w) => w.type === "COLLECTION");
    const savingsAfterFail = walletsAfterFail.find((w) => w.id === savingsWallet.body.wallet.id);
    expect(collectionAfterFail?.balanceKobo).toBe(5_000_000);
    expect(savingsAfterFail?.balanceKobo).toBe(2_000_000);

    // Re-running with SAME idempotencyKey must deduplicate (no new transfer calls!)
    const dupRes = await agent
      .post("/api/v1/split-runs/execute")
      .send({ idempotencyKey: "split_run:dec2026:cycle1" });
    expect(dupRes.status).toBe(200);
    expect(dupRes.body.deduplicated).toBe(true);
    expect(transferCalls).toHaveLength(2);

    // Retry ONLY failed legs -> must invoke ONLY Mom (0987654321), NEVER Landlord (0123456789)!
    const retryRes = await agent.post(`/api/v1/split-runs/${runRes.body.run.id}/retry`).send({});
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.retriedCount).toBe(1);
    expect(retryRes.body.run.status).toBe("COMPLETED");
    expect(transferCalls).toHaveLength(3);
    expect(transferCalls[2]?.accountNumber).toBe("0987654321");

    // Final collection balance = exact remainder ₦25,000 (2,500,000 kobo)
    const walletsFinal = await conn.db.select().from(wallets).where(eq(wallets.userId, userId));
    const collectionFinal = walletsFinal.find((w) => w.type === "COLLECTION");
    expect(collectionFinal?.balanceKobo).toBe(2_500_000);

    // Receipt endpoint returns formatted receipt
    const receiptRes = await agent.get(`/api/v1/split-runs/${runRes.body.run.id}/receipt`);
    expect(receiptRes.status).toBe(200);
    expect(receiptRes.body.receipt.formatted.totalInput).toBe("₦100,000.00");
  });

  it("prevents concurrent double-spend via MySQL FOR UPDATE row locking", async () => {
    const app = createApp({ db: conn.db });
    const { agent, res: signupRes } = await createAuthenticatedAgent(app, {
      email: "concurrency@paysplit.ng",
    });
    const userId = signupRes.body.user.id as string;

    await conn.db.update(users).set({ kycStatus: "VERIFIED" }).where(eq(users.id, userId));
    const savingsWallet = await agent.post("/api/v1/wallets").send({ name: "Vault" });

    // Rule moves 100% of incoming balance into Vault
    await agent.post("/api/v1/split-rules").send({
      name: "Sweep All",
      priority: 1,
      allocationType: "PERCENTAGE",
      percentageBps: 10_000,
      destinationType: "WALLET",
      destinationWalletId: savingsWallet.body.wallet.id,
    });

    await agent
      .post("/api/v1/payments/sandbox/simulate-payin")
      .send({ amountKobo: 10_000_000, senderName: "Employer" });

    // Fire 2 simultaneous full-balance split executions with distinct idempotency keys
    const [r1, r2] = await Promise.all([
      agent
        .post("/api/v1/split-runs/execute")
        .send({ amountKobo: 10_000_000, idempotencyKey: "concurrent_run_1" }),
      agent
        .post("/api/v1/split-runs/execute")
        .send({ amountKobo: 10_000_000, idempotencyKey: "concurrent_run_2" }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 400]);

    const userWallets = await conn.db.select().from(wallets).where(eq(wallets.userId, userId));
    const collection = userWallets.find((w) => w.type === "COLLECTION");
    const vault = userWallets.find((w) => w.id === savingsWallet.body.wallet.id);
    expect(collection?.balanceKobo).toBe(0);
    expect(vault?.balanceKobo).toBe(10_000_000);
  });
});
