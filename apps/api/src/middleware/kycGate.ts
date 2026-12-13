import type { NextFunction, Response } from "express";
import { ForbiddenError, UnauthorizedError } from "../lib/errors.js";
import type { AuthenticatedRequest } from "./auth.js";

/**
 * Non-negotiable compliance invariant:
 * Rejects (403 Forbidden) any split execution, split leg retry, or external beneficiary
 * disbursement unless user.kycStatus === "VERIFIED".
 */
export function requireVerifiedKyc(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction,
): void {
  if (!req.user) {
    next(new UnauthorizedError("Authentication required"));
    return;
  }

  if (req.user.kycStatus !== "VERIFIED") {
    next(
      new ForbiddenError(
        "KYC verification is required before executing splits or disbursing funds. Please complete NIN/BVN + liveness verification.",
        "KYC_NOT_VERIFIED",
        { currentKycStatus: req.user.kycStatus },
      ),
    );
    return;
  }

  next();
}
