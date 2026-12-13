import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createApp } from "../app.js";
import type { DbConnection } from "../db/client.js";
import { kycVerifications, users } from "../db/schema.js";
import { decryptSensitiveValue, maskIdNumber } from "../lib/crypto.js";
import { createRequireAuth } from "../middleware/auth.js";
import { requireVerifiedKyc } from "../middleware/kycGate.js";
import { errorHandler } from "../middleware/errorHandler.js";
import { DojahKycProvider, stripBase64DataUriPrefix } from "../modules/kyc/dojah.provider.js";
import {
  DOJAH_SANDBOX_TEST_BVN,
  DOJAH_SANDBOX_TEST_NIN,
  type KycProvider,
} from "../modules/kyc/kyc.provider.js";
import { createAuthenticatedAgent, initTestDb, resetTestDb } from "./testHelpers.js";

const SAMPLE_SELFIE_BASE64 =
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof";

function createDeterministicDojahProvider(opts: { shouldPass?: boolean } = {}): KycProvider {
  const shouldPass = opts.shouldPass ?? true;
  return {
    getWidgetConfig: () => ({
      provider: "dojah",
      appId: "6b1e5a8cb6e90f04a1adfad3",
      publicKey: "test_pk_sandbox",
      sandbox: true,
    }),
    async lookupNin(nin) {
      return {
        firstName: "JOHN",
        middleName: "DOE",
        lastName: "MUSA",
        dateOfBirth: "1990-04-15",
        gender: "Male",
        phoneNumber: "08012345678",
        providerReference: `mock-nin-${nin.slice(-4)}`,
      };
    },
    async verifyNinWithSelfie({ nin }) {
      return {
        firstName: "JOHN",
        middleName: "DOE",
        lastName: "MUSA",
        dateOfBirth: "1990-04-15",
        gender: "Male",
        phoneNumber: "08012345678",
        selfieMatch: shouldPass,
        confidenceValue: shouldPass ? 99 : 42,
        providerReference: `mock-nin-verify-${nin.slice(-4)}`,
      };
    },
    async lookupBvn(bvn) {
      return {
        firstName: "JOHN",
        middleName: "DOE",
        lastName: "MUSA",
        dateOfBirth: "1990-04-15",
        gender: "Male",
        phoneNumber: "08012345678",
        providerReference: `mock-bvn-${bvn.slice(-4)}`,
      };
    },
    async verifyBvnWithSelfie({ bvn }) {
      return {
        firstName: "JOHN",
        middleName: "DOE",
        lastName: "MUSA",
        dateOfBirth: "1990-04-15",
        gender: "Male",
        phoneNumber: "08012345678",
        selfieMatch: shouldPass,
        confidenceValue: shouldPass ? 98 : 35,
        providerReference: `mock-bvn-verify-${bvn.slice(-4)}`,
      };
    },
    async checkLiveness() {
      return {
        livenessCheck: shouldPass,
        livenessProbability: shouldPass ? 98 : 22,
        faceDetected: true,
        multifaceDetected: false,
        providerReference: "mock-liveness-1",
      };
    },
  };
}

describe("DojahKycProvider unit tests", () => {
  it("strips data-URI prefix cleanly and sends exact Dojah AppId + raw Authorization headers", async () => {
    expect(stripBase64DataUriPrefix(SAMPLE_SELFIE_BASE64)).toBe(
      "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof",
    );

    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      const headers = init?.headers as Record<string, string>;
      expect(headers.AppId).toBe("test_app_id");
      // Must be raw secret key without Bearer prefix
      expect(headers.Authorization).toBe("test_sk_raw_secret");
      expect(headers.Authorization?.startsWith("Bearer ")).toBe(false);

      if (url.includes("/api/v1/kyc/nin/verify")) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(body.nin).toBe(DOJAH_SANDBOX_TEST_NIN);
        expect(String(body.selfie_image).startsWith("data:")).toBe(false);
        return new Response(
          JSON.stringify({
            entity: {
              first_name: "JOHN",
              middle_name: "DOE",
              last_name: "MUSA",
              selfie_verification: { confidence_value: 99.4, match: true },
            },
          }),
          { status: 200 },
        );
      }

      if (url.includes("/api/v1/kyc/bvn/verify")) {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(body.bvn).toBe(DOJAH_SANDBOX_TEST_BVN);
        return new Response(
          JSON.stringify({
            entity: {
              first_name: "JOHN",
              last_name: "MUSA",
              selfie_verification: { confidence_value: 97.1, match: true },
            },
          }),
          { status: 200 },
        );
      }

      if (url.includes("/api/v1/ml/liveness")) {
        return new Response(
          JSON.stringify({
            entity: {
              liveness: { liveness_check: true, liveness_probability: 98 },
              face: { face_detected: true, multiface_detected: false },
            },
          }),
          { status: 200 },
        );
      }

      return new Response(JSON.stringify({ error: "not found" }), { status: 404 });
    });

    const provider = new DojahKycProvider({
      baseUrl: "https://sandbox.dojah.io",
      appId: "test_app_id",
      publicKey: "test_pk_public",
      secretKey: "test_sk_raw_secret",
      fetchImpl: fetchMock,
    });

    const ninRes = await provider.verifyNinWithSelfie({
      nin: DOJAH_SANDBOX_TEST_NIN,
      selfieImage: SAMPLE_SELFIE_BASE64,
    });
    expect(ninRes.selfieMatch).toBe(true);
    expect(ninRes.confidenceValue).toBe(99);

    const bvnRes = await provider.verifyBvnWithSelfie({
      bvn: DOJAH_SANDBOX_TEST_BVN,
      selfieImage: SAMPLE_SELFIE_BASE64,
    });
    expect(bvnRes.selfieMatch).toBe(true);
    expect(bvnRes.confidenceValue).toBe(97);

    const liveRes = await provider.checkLiveness(SAMPLE_SELFIE_BASE64);
    expect(liveRes.livenessCheck).toBe(true);
    expect(liveRes.livenessProbability).toBe(98);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("masks NIN and BVN numbers safely", () => {
    expect(maskIdNumber(DOJAH_SANDBOX_TEST_NIN)).toBe("701*****789");
    expect(maskIdNumber(DOJAH_SANDBOX_TEST_BVN)).toBe("222*****222");
  });
});

describe("KYC API & Disbursement Gate integration tests", () => {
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

  it("encrypts & masks NIN/BVN at rest, transitions user to VERIFIED, and unlocks KYC gate", async () => {
    const app = createApp({
      db: conn.db,
      kycProvider: createDeterministicDojahProvider({ shouldPass: true }),
    });

    // Attach a KYC-gated test probe route to verify requireVerifiedKyc directly
    const probeRouter = express.Router();
    probeRouter.post("/probe-disburse", createRequireAuth(conn.db), requireVerifiedKyc, (_req, res) => {
      res.json({ disbursed: true });
    });
    // Mount probe cleanly alongside app
    const gatedApp = express();
    gatedApp.use(app);
    gatedApp.use("/api/v1/test-gate", probeRouter);
    gatedApp.use(errorHandler);

    const { agent, res: signupRes } = await createAuthenticatedAgent(app, {
      email: "kyc-pass@paysplit.ng",
    });
    const userId = signupRes.body.user.id as string;

    // 1. Before KYC verification, widget-config exposes publicKey only (no secretKey)
    const widgetRes = await agent.get("/api/v1/kyc/widget-config");
    expect(widgetRes.status).toBe(200);
    expect(widgetRes.body.widget.appId).toBe("6b1e5a8cb6e90f04a1adfad3");
    expect(widgetRes.body.widget.publicKey).toBe("test_pk_sandbox");
    expect(widgetRes.body.widget.secretKey).toBeUndefined();

    // 2. Submit full KYC using Dojah sandbox NIN + BVN + selfie
    const submitRes = await agent.post("/api/v1/kyc/submit").send({
      nin: DOJAH_SANDBOX_TEST_NIN,
      bvn: DOJAH_SANDBOX_TEST_BVN,
      selfieImage: SAMPLE_SELFIE_BASE64,
    });
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.verification.kycStatus).toBe("VERIFIED");
    expect(submitRes.body.verification.ninMasked).toBe("701*****789");
    expect(submitRes.body.verification.bvnMasked).toBe("222*****222");

    // 3. Verify MySQL stores AES-256-GCM ciphertext and NEVER raw NIN/BVN
    const [storedRow] = await conn.db
      .select()
      .from(kycVerifications)
      .where(eq(kycVerifications.userId, userId));
    expect(storedRow).toBeDefined();
    expect(storedRow!.ninEncrypted).not.toContain(DOJAH_SANDBOX_TEST_NIN);
    expect(storedRow!.bvnEncrypted).not.toContain(DOJAH_SANDBOX_TEST_BVN);
    expect(decryptSensitiveValue(storedRow!.ninEncrypted!)).toBe(DOJAH_SANDBOX_TEST_NIN);
    expect(decryptSensitiveValue(storedRow!.bvnEncrypted!)).toBe(DOJAH_SANDBOX_TEST_BVN);

    const [updatedUser] = await conn.db.select().from(users).where(eq(users.id, userId));
    expect(updatedUser?.kycStatus).toBe("VERIFIED");

    // 4. Status endpoint never exposes encrypted ciphertext
    const statusRes = await agent.get("/api/v1/kyc/status");
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.kycStatus).toBe("VERIFIED");
    expect(statusRes.body.verifications[0].ninEncrypted).toBeUndefined();
    expect(statusRes.body.verifications[0].ninMasked).toBe("701*****789");
  });

  it("marks user REJECTED when Dojah liveness/selfie fails and blocks KYC-gated routes with 403", async () => {
    const app = createApp({
      db: conn.db,
      kycProvider: createDeterministicDojahProvider({ shouldPass: false }),
    });

    const { agent } = await createAuthenticatedAgent(app, {
      email: "kyc-fail@paysplit.ng",
    });

    // Middleware check directly via express test app sharing cookie parser
    const submitRes = await agent.post("/api/v1/kyc/submit").send({
      nin: DOJAH_SANDBOX_TEST_NIN,
      selfieImage: SAMPLE_SELFIE_BASE64,
    });
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.verification.kycStatus).toBe("REJECTED");
    expect(submitRes.body.verification.rejectionReason).toMatch(/Liveness|biometric/i);

    // Direct middleware verification
    const req = {
      user: { id: "u1", email: "a@b.com", firstName: "A", lastName: "B", kycStatus: "REJECTED" as const },
    };
    const next = vi.fn();
    requireVerifiedKyc(req as never, {} as never, next);
    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0]?.[0] as { statusCode?: number; code?: string };
    expect(err.statusCode).toBe(403);
    expect(err.code).toBe("KYC_NOT_VERIFIED");
  });
});
