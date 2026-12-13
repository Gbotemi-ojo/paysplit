import { Router } from "express";
import {
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
  signupSchema,
} from "@paysplit/shared";
import type { Database } from "../../db/client.js";
import {
  REFRESH_COOKIE_NAME,
  clearAuthCookies,
  createRequireAuth,
  setAuthCookies,
  type AuthenticatedRequest,
} from "../../middleware/auth.js";
import { validateBody } from "../../middleware/validate.js";
import { UnauthorizedError } from "../../lib/errors.js";
import { env } from "../../config/env.js";
import { AuthService } from "./auth.service.js";

export function createAuthRouter(db: Database): Router {
  const router = Router();
  const authService = new AuthService(db);
  const requireAuth = createRequireAuth(db);

  router.post("/signup", validateBody(signupSchema), async (req, res, next) => {
    try {
      const result = await authService.signup(req.body, {
        userAgent: req.headers["user-agent"],
        ipAddress: req.ip,
      });
      setAuthCookies(res, result.accessToken, result.refreshToken);
      res.status(201).json({ user: result.user });
    } catch (err) {
      next(err);
    }
  });

  router.post("/login", validateBody(loginSchema), async (req, res, next) => {
    try {
      const result = await authService.login(req.body, {
        userAgent: req.headers["user-agent"],
        ipAddress: req.ip,
      });
      setAuthCookies(res, result.accessToken, result.refreshToken);
      res.json({ user: result.user });
    } catch (err) {
      next(err);
    }
  });

  router.post("/refresh", async (req, res, next) => {
    try {
      const rawToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
      if (!rawToken) {
        throw new UnauthorizedError("Missing refresh token cookie", "MISSING_REFRESH_TOKEN");
      }
      const result = await authService.refresh(rawToken, {
        userAgent: req.headers["user-agent"],
        ipAddress: req.ip,
      });
      setAuthCookies(res, result.accessToken, result.refreshToken);
      res.json({ user: result.user });
    } catch (err) {
      next(err);
    }
  });

  router.post("/logout", async (req, res, next) => {
    try {
      const rawToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
      await authService.logout(rawToken);
      clearAuthCookies(res);
      res.json({ message: "Logged out successfully" });
    } catch (err) {
      next(err);
    }
  });

  router.get("/me", requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = await authService.getProfile(req.user!.id);
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  router.post("/forgot-password", validateBody(forgotPasswordSchema), async (req, res, next) => {
    try {
      const result = await authService.requestPasswordReset(req.body.email);
      res.json({
        message: "If an account exists for that email, a password reset link has been sent.",
        ...(env.NODE_ENV === "test" && result.resetToken ? { resetToken: result.resetToken } : {}),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/reset-password", validateBody(resetPasswordSchema), async (req, res, next) => {
    try {
      await authService.resetPassword(req.body.token, req.body.newPassword);
      clearAuthCookies(res);
      res.json({ message: "Password updated successfully. Please sign in again." });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
