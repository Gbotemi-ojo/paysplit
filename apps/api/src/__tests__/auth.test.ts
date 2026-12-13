import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createApp } from "../app.js";
import type { DbConnection } from "../db/client.js";
import { wallets } from "../db/schema.js";
import { createAuthenticatedAgent, initTestDb, resetTestDb } from "./testHelpers.js";

describe("Auth API integration tests", () => {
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

  it("signs up a user, sets HttpOnly cookies, and auto-provisions a primary COLLECTION wallet", async () => {
    const app = createApp({ db: conn.db });
    const { agent, res } = await createAuthenticatedAgent(app, {
      email: "ada@paysplit.ng",
    });

    expect(res.status).toBe(201);
    expect(res.body.user.email).toBe("ada@paysplit.ng");
    expect(res.body.user.kycStatus).toBe("UNVERIFIED");
    expect(res.body.user.passwordHash).toBeUndefined();

    const setCookies = res.headers["set-cookie"] as unknown as string[];
    expect(setCookies.some((c) => c.includes("paysplit_access_token") && c.includes("HttpOnly"))).toBe(true);
    expect(setCookies.some((c) => c.includes("paysplit_refresh_token") && c.includes("HttpOnly"))).toBe(true);

    // Primary COLLECTION wallet must exist in MySQL
    const userWallets = await conn.db
      .select()
      .from(wallets)
      .where(eq(wallets.userId, res.body.user.id));
    expect(userWallets).toHaveLength(1);
    expect(userWallets[0]?.type).toBe("COLLECTION");
    expect(userWallets[0]?.isPrimary).toBe(true);
    expect(userWallets[0]?.balanceKobo).toBe(0);

    // Protected route /me succeeds with session cookies
    const meRes = await agent.get("/api/v1/auth/me");
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe("ada@paysplit.ng");
  });

  it("rejects duplicate email signup with 409 Conflict", async () => {
    const app = createApp({ db: conn.db });
    await createAuthenticatedAgent(app, { email: "dup@paysplit.ng" });
    const second = await createAuthenticatedAgent(app, { email: "dup@paysplit.ng" });
    expect(second.res.status).toBe(409);
    expect(second.res.body.error.code).toBe("EMAIL_EXISTS");
  });

  it("rejects unauthenticated requests to protected routes with 401", async () => {
    const app = createApp({ db: conn.db });
    const res = await request(app).get("/api/v1/auth/me");
    expect(res.status).toBe(401);
  });

  it("supports login, refresh token rotation, logout, and password reset", async () => {
    const app = createApp({ db: conn.db });
    const { payload } = await createAuthenticatedAgent(app, {
      email: "rotate@paysplit.ng",
      password: "OldPassword123",
    });

    // Fresh login
    const agent = request.agent(app);
    const badLogin = await agent
      .post("/api/v1/auth/login")
      .send({ email: payload.email, password: "WrongPassword1" });
    expect(badLogin.status).toBe(401);

    const loginRes = await agent
      .post("/api/v1/auth/login")
      .send({ email: payload.email, password: payload.password });
    expect(loginRes.status).toBe(200);

    // Refresh token rotation
    const refreshRes = await agent.post("/api/v1/auth/refresh");
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.user.email).toBe(payload.email);

    // Logout revokes session
    const logoutRes = await agent.post("/api/v1/auth/logout");
    expect(logoutRes.status).toBe(200);

    const meAfterLogout = await agent.get("/api/v1/auth/me");
    expect(meAfterLogout.status).toBe(401);

    // Password reset flow
    const forgotRes = await request(app)
      .post("/api/v1/auth/forgot-password")
      .send({ email: payload.email });
    expect(forgotRes.status).toBe(200);
    expect(forgotRes.body.resetToken).toBeTruthy();

    const resetRes = await request(app).post("/api/v1/auth/reset-password").send({
      token: forgotRes.body.resetToken,
      newPassword: "NewPassword456",
    });
    expect(resetRes.status).toBe(200);

    const newLoginRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: payload.email, password: "NewPassword456" });
    expect(newLoginRes.status).toBe(200);
  });

  it("sends a 6-digit email OTP on signup, rejects wrong OTP, enforces resend cooldown, and verifies email", async () => {
    const app = createApp({ db: conn.db });
    const { agent, res: signupRes } = await createAuthenticatedAgent(app, {
      email: "otp-user@paysplit.ng",
    });

    expect(signupRes.status).toBe(201);
    expect(signupRes.body.user.emailVerified).toBe(false);
    expect(signupRes.body.otpSent).toBe(true);
    expect(signupRes.body.devOtpPreview).toMatch(/^\d{6}$/);

    // Wrong OTP fails with 400
    const badOtpRes = await agent.post("/api/v1/auth/verify-email").send({
      email: "otp-user@paysplit.ng",
      otp: "000000",
    });
    expect(badOtpRes.status).toBe(400);
    expect(badOtpRes.body.error.code).toBe("INVALID_OTP");

    // Immediate resend hits 60-second cooldown (429)
    const cooldownRes = await agent.post("/api/v1/auth/resend-otp").send({
      email: "otp-user@paysplit.ng",
    });
    expect(cooldownRes.status).toBe(429);
    expect(cooldownRes.body.error.code).toBe("OTP_COOLDOWN");

    // Correct 6-digit OTP verifies email cleanly
    const verifyRes = await agent.post("/api/v1/auth/verify-email").send({
      email: "otp-user@paysplit.ng",
      otp: signupRes.body.devOtpPreview,
    });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.verified).toBe(true);
    expect(verifyRes.body.user.emailVerified).toBe(true);
  });
});
