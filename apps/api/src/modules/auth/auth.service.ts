import { and, eq, gt, isNull } from "drizzle-orm";
import jwt, { type SignOptions } from "jsonwebtoken";
import { v4 as uuidv4 } from "uuid";
import type { UserProfile } from "@paysplit/shared";
import { env } from "../../config/env.js";
import type { Database } from "../../db/client.js";
import { refreshTokens, users, wallets } from "../../db/schema.js";
import {
  generateRandomToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from "../../lib/crypto.js";
import { BadRequestError, ConflictError, UnauthorizedError } from "../../lib/errors.js";

export interface AuthTokenPayload {
  sub: string;
  email: string;
  type: "access" | "refresh";
  jti: string;
}

export interface SessionContext {
  userAgent?: string;
  ipAddress?: string;
}

export interface AuthResult {
  user: UserProfile;
  accessToken: string;
  refreshToken: string;
}

export function toUserProfile(row: typeof users.$inferSelect): UserProfile {
  return {
    id: row.id,
    email: row.email,
    firstName: row.firstName,
    lastName: row.lastName,
    phone: row.phone ?? null,
    kycStatus: row.kycStatus,
    autoSplitEnabled: row.autoSplitEnabled,
    payCycleFrequency: row.payCycleFrequency,
    nextPayCycleAt: row.nextPayCycleAt ? row.nextPayCycleAt.toISOString() : null,
    virtualAccountNumber: row.virtualAccountNumber ?? null,
    virtualAccountBank: row.virtualAccountBank ?? null,
    virtualAccountName: row.virtualAccountName ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function signAccessToken(userId: string, email: string): string {
  const payload: AuthTokenPayload = {
    sub: userId,
    email,
    type: "access",
    jti: uuidv4(),
  };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions["expiresIn"],
  });
}

export function signRefreshToken(userId: string, email: string): string {
  const payload: AuthTokenPayload = {
    sub: userId,
    email,
    type: "refresh",
    jti: uuidv4(),
  };
  return jwt.sign(payload, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_EXPIRES_IN as SignOptions["expiresIn"],
  });
}

export function verifyAccessToken(token: string): AuthTokenPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AuthTokenPayload;
    if (decoded.type !== "access" || !decoded.sub) {
      throw new UnauthorizedError("Invalid access token");
    }
    return decoded;
  } catch {
    throw new UnauthorizedError("Invalid or expired access token");
  }
}

export function verifyRefreshToken(token: string): AuthTokenPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_REFRESH_SECRET) as AuthTokenPayload;
    if (decoded.type !== "refresh" || !decoded.sub) {
      throw new UnauthorizedError("Invalid refresh token");
    }
    return decoded;
  } catch {
    throw new UnauthorizedError("Invalid or expired refresh token");
  }
}

export class AuthService {
  constructor(private readonly db: Database) {}

  async signup(
    input: {
      email: string;
      password: string;
      firstName: string;
      lastName: string;
      phone?: string;
    },
    ctx: SessionContext = {},
  ): Promise<AuthResult> {
    const normalizedEmail = input.email.toLowerCase();
    const existing = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (existing.length > 0) {
      throw new ConflictError("An account with this email already exists", "EMAIL_EXISTS");
    }

    const passwordHash = await hashPassword(input.password);
    const userId = uuidv4();
    const collectionWalletId = uuidv4();

    await this.db.transaction(async (tx) => {
      await tx.insert(users).values({
        id: userId,
        email: normalizedEmail,
        passwordHash,
        firstName: input.firstName,
        lastName: input.lastName,
        phone: input.phone ?? null,
        kycStatus: "UNVERIFIED",
      });

      await tx.insert(wallets).values({
        id: collectionWalletId,
        userId,
        name: "Salary Collection Wallet",
        type: "COLLECTION",
        currency: "NGN",
        balanceKobo: 0,
        isPrimary: true,
      });
    });

    const [created] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!created) {
      throw new Error("Failed to load newly created user");
    }

    const tokens = await this.issueSessionTokens(created.id, created.email, ctx);
    return {
      user: toUserProfile(created),
      ...tokens,
    };
  }

  async login(
    input: { email: string; password: string },
    ctx: SessionContext = {},
  ): Promise<AuthResult> {
    const normalizedEmail = input.email.toLowerCase();
    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (!user) {
      throw new UnauthorizedError("Invalid email or password", "INVALID_CREDENTIALS");
    }

    const valid = await verifyPassword(user.passwordHash, input.password);
    if (!valid) {
      throw new UnauthorizedError("Invalid email or password", "INVALID_CREDENTIALS");
    }

    const tokens = await this.issueSessionTokens(user.id, user.email, ctx);
    return {
      user: toUserProfile(user),
      ...tokens,
    };
  }

  async refresh(rawRefreshToken: string, ctx: SessionContext = {}): Promise<AuthResult> {
    const payload = verifyRefreshToken(rawRefreshToken);
    const tokenHash = sha256Hex(rawRefreshToken);
    const now = new Date();

    const [stored] = await this.db
      .select()
      .from(refreshTokens)
      .where(
        and(
          eq(refreshTokens.tokenHash, tokenHash),
          eq(refreshTokens.userId, payload.sub),
          isNull(refreshTokens.revokedAt),
          gt(refreshTokens.expiresAt, now),
        ),
      )
      .limit(1);

    if (!stored) {
      throw new UnauthorizedError("Refresh token revoked or expired", "INVALID_REFRESH_TOKEN");
    }

    // Rotate refresh token
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: now })
      .where(eq(refreshTokens.id, stored.id));

    const [user] = await this.db.select().from(users).where(eq(users.id, payload.sub)).limit(1);
    if (!user) {
      throw new UnauthorizedError("User account not found");
    }

    const tokens = await this.issueSessionTokens(user.id, user.email, ctx);
    return {
      user: toUserProfile(user),
      ...tokens,
    };
  }

  async logout(rawRefreshToken?: string): Promise<void> {
    if (!rawRefreshToken) return;
    const tokenHash = sha256Hex(rawRefreshToken);
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(eq(refreshTokens.tokenHash, tokenHash));
  }

  async getProfile(userId: string): Promise<UserProfile> {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) {
      throw new UnauthorizedError("User not found");
    }
    return toUserProfile(user);
  }

  async requestPasswordReset(email: string): Promise<{ resetToken?: string }> {
    const normalizedEmail = email.toLowerCase();
    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (!user) {
      // Never leak whether email exists
      return {};
    }

    const resetToken = generateRandomToken(24);
    const tokenHash = sha256Hex(resetToken);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

    await this.db
      .update(users)
      .set({
        passwordResetTokenHash: tokenHash,
        passwordResetExpiresAt: expiresAt,
      })
      .where(eq(users.id, user.id));

    return { resetToken };
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const tokenHash = sha256Hex(token);
    const now = new Date();

    const [user] = await this.db
      .select()
      .from(users)
      .where(
        and(eq(users.passwordResetTokenHash, tokenHash), gt(users.passwordResetExpiresAt, now)),
      )
      .limit(1);

    if (!user) {
      throw new BadRequestError("Invalid or expired password reset token", "INVALID_RESET_TOKEN");
    }

    const passwordHash = await hashPassword(newPassword);

    await this.db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          passwordHash,
          passwordResetTokenHash: null,
          passwordResetExpiresAt: null,
        })
        .where(eq(users.id, user.id));

      // Revoke existing sessions
      await tx
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(and(eq(refreshTokens.userId, user.id), isNull(refreshTokens.revokedAt)));
    });
  }

  private async issueSessionTokens(
    userId: string,
    email: string,
    ctx: SessionContext,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const accessToken = signAccessToken(userId, email);
    const refreshToken = signRefreshToken(userId, email);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await this.db.insert(refreshTokens).values({
      id: uuidv4(),
      userId,
      tokenHash: sha256Hex(refreshToken),
      expiresAt,
      userAgent: ctx.userAgent?.slice(0, 250) ?? null,
      ipAddress: ctx.ipAddress?.slice(0, 60) ?? null,
    });

    return { accessToken, refreshToken };
  }
}
