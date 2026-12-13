import type { NextFunction, Request, Response } from "express";
import { eq } from "drizzle-orm";
import type { KycStatus } from "@paysplit/shared";
import { env } from "../config/env.js";
import type { Database } from "../db/client.js";
import { users } from "../db/schema.js";
import { UnauthorizedError } from "../lib/errors.js";
import { verifyAccessToken } from "../modules/auth/auth.service.js";

export const ACCESS_COOKIE_NAME = "paysplit_access_token";
export const REFRESH_COOKIE_NAME = "paysplit_refresh_token";

export interface AuthenticatedUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  kycStatus: KycStatus;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export function setAuthCookies(res: Response, accessToken: string, refreshToken: string): void {
  const isProd = env.NODE_ENV === "production";
  res.cookie(ACCESS_COOKIE_NAME, accessToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: "strict",
    path: "/",
    maxAge: 15 * 60 * 1000,
  });
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: "strict",
    path: "/api/v1/auth",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookies(res: Response): void {
  const isProd = env.NODE_ENV === "production";
  res.clearCookie(ACCESS_COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: "strict",
    path: "/",
  });
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: "strict",
    path: "/api/v1/auth",
  });
}

export function createRequireAuth(db: Database) {
  return async (req: AuthenticatedRequest, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const cookieToken = req.cookies?.[ACCESS_COOKIE_NAME] as string | undefined;
      const authHeader = req.headers.authorization;
      const bearerToken =
        authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : undefined;

      const token = cookieToken || bearerToken;
      if (!token) {
        throw new UnauthorizedError("Authentication required");
      }

      const payload = verifyAccessToken(token);
      const [user] = await db
        .select({
          id: users.id,
          email: users.email,
          firstName: users.firstName,
          lastName: users.lastName,
          kycStatus: users.kycStatus,
        })
        .from(users)
        .where(eq(users.id, payload.sub))
        .limit(1);

      if (!user) {
        throw new UnauthorizedError("User account no longer exists");
      }

      req.user = user;
      next();
    } catch (err) {
      next(err);
    }
  };
}
