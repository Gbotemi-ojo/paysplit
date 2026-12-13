import { Router } from "express";
import { z } from "zod";
import {
  forgotPasswordSchema,
  loginSchema,
  resendEmailOtpSchema,
  resetPasswordSchema,
  signupSchema,
  verifyEmailOtpSchema,
} from "@paysplit/shared";

const updateProfileSchema = z.object({
  firstName: z.string().trim().min(2).max(80).optional(),
  lastName: z.string().trim().min(2).max(80).optional(),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9]{10,15}$/, "Enter a valid phone number")
    .nullable()
    .optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128)
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
    .regex(/[0-9]/, "Password must contain at least one number"),
});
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
import type { EmailService } from "../notifications/email.service.js";
import { AuthService } from "./auth.service.js";

export function createAuthRouter(db: Database, emailService?: EmailService): Router {
  const router = Router();
  const authService = new AuthService(db, emailService);
  const requireAuth = createRequireAuth(db);

  router.post("/signup", validateBody(signupSchema), async (req, res, next) => {
    try {
      const result = await authService.signup(req.body, {
        userAgent: req.headers["user-agent"],
        ipAddress: req.ip,
      });
      setAuthCookies(res, result.accessToken, result.refreshToken);
      res.status(201).json({
        user: result.user,
        otpSent: Boolean(result.otpSent),
        ...(result.devOtpPreview ? { devOtpPreview: result.devOtpPreview } : {}),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/verify-email", validateBody(verifyEmailOtpSchema), async (req, res, next) => {
    try {
      const result = await authService.verifyEmailOtp(req.body.email, req.body.otp, {
        userAgent: req.headers["user-agent"],
        ipAddress: req.ip,
      });
      setAuthCookies(res, result.accessToken, result.refreshToken);
      res.json({ user: result.user, verified: true });
    } catch (err) {
      next(err);
    }
  });

  router.post("/resend-otp", validateBody(resendEmailOtpSchema), async (req, res, next) => {
    try {
      const result = await authService.resendEmailOtp(req.body.email);
      res.json(result);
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

  router.patch(
    "/profile",
    requireAuth,
    validateBody(updateProfileSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = await authService.updateProfile(req.user!.id, req.body);
        res.json({ user });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/change-password",
    requireAuth,
    validateBody(changePasswordSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        await authService.changePassword(
          req.user!.id,
          req.body.currentPassword,
          req.body.newPassword,
        );
        res.json({ message: "Password updated successfully" });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post("/forgot-password", validateBody(forgotPasswordSchema), async (req, res, next) => {
    try {
      const result = await authService.requestPasswordReset(req.body.email);
      res.json({
        message: "If an account exists for that email, a password reset link has been sent.",
        ...(result.resetToken ? { resetToken: result.resetToken } : {}),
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
