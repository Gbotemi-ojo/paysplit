import { z } from "zod";
import { BPS_MAX } from "./money.js";

export const kycStatusSchema = z.enum(["UNVERIFIED", "PENDING", "VERIFIED", "REJECTED"]);
export const walletTypeSchema = z.enum(["COLLECTION", "SAVINGS"]);
export const allocationTypeSchema = z.enum(["FIXED", "PERCENTAGE"]);
export const destinationTypeSchema = z.enum(["WALLET", "BENEFICIARY"]);
export const payCycleFrequencySchema = z.enum(["NONE", "DAILY", "WEEKLY", "BIWEEKLY", "MONTHLY"]);

/**
 * Normalizes Nigerian mobile numbers (11-digit local e.g. 08012345678,
 * 10-digit suffix after +234 e.g. 8012345678, or E.164 +2348012345678)
 * into canonical E.164 format `+234XXXXXXXXXX`.
 */
export function normalizeNigerianPhone(raw: string): string | null {
  const cleaned = raw.replace(/[\s\-()]/g, "");
  let subscriber: string;

  if (cleaned.startsWith("+234")) {
    subscriber = cleaned.slice(4);
  } else if (cleaned.startsWith("234") && cleaned.length >= 13) {
    subscriber = cleaned.slice(3);
  } else if (cleaned.startsWith("0")) {
    subscriber = cleaned.slice(1);
  } else {
    subscriber = cleaned;
  }

  // Strip an accidental extra leading 0 after +234 (e.g. +23408012345678 -> 8012345678)
  if (subscriber.length === 11 && subscriber.startsWith("0")) {
    subscriber = subscriber.slice(1);
  }

  // Nigerian mobile prefixes: 70x, 80x, 81x, 90x, 91x (10 digits after +234 = 11 digits with leading 0)
  if (!/^[789][01]\d{8}$/.test(subscriber)) {
    return null;
  }

  return `+234${subscriber}`;
}

export const nigerianPhoneSchema = z
  .string()
  .trim()
  .min(1, "Nigerian phone number is required")
  .transform((val, ctx) => {
    const normalized = normalizeNigerianPhone(val);
    if (!normalized) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Enter a valid 11-digit Nigerian phone number (e.g. 08012345678 or +2348012345678)",
      });
      return z.NEVER;
    }
    return normalized;
  });

export const signupSchema = z.object({
  email: z.string().trim().email("Enter a valid email address").max(255),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128)
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
    .regex(/[0-9]/, "Password must contain at least one number"),
  firstName: z.string().trim().min(2, "First name is required").max(80),
  lastName: z.string().trim().min(2, "Last name is required").max(80),
  phone: nigerianPhoneSchema,
});

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(10, "Invalid reset token"),
  newPassword: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128)
    .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
    .regex(/[0-9]/, "Password must contain at least one number"),
});

export const verifyEmailOtpSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "OTP must be a 6-digit numeric code"),
});

export const resendEmailOtpSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
});

export const ninSchema = z
  .string()
  .trim()
  .regex(/^\d{11}$/, "NIN must be exactly 11 digits");

export const bvnSchema = z
  .string()
  .trim()
  .regex(/^\d{11}$/, "BVN must be exactly 11 digits");

export const base64ImageSchema = z
  .string()
  .trim()
  .min(20, "Selfie image payload is required")
  .max(5_000_000, "Selfie image is too large");

export const verifyNinSchema = z.object({
  nin: ninSchema,
  selfieImage: base64ImageSchema.optional(),
  threshold: z.number().int().min(50).max(100).optional(),
});

export const verifyBvnSchema = z.object({
  bvn: bvnSchema,
  selfieImage: base64ImageSchema.optional(),
  threshold: z.number().int().min(50).max(100).optional(),
});

export const livenessSchema = z.object({
  image: base64ImageSchema,
});

export const submitKycSchema = z
  .object({
    nin: ninSchema.optional(),
    bvn: bvnSchema.optional(),
    selfieImage: base64ImageSchema,
    threshold: z.number().int().min(50).max(100).default(85),
  })
  .refine((data) => Boolean(data.nin || data.bvn), {
    message: "Provide at least a valid 11-digit NIN or BVN",
    path: ["nin"],
  });

export const createWalletSchema = z.object({
  name: z.string().trim().min(2, "Wallet name is required").max(80),
  targetAmountKobo: z.number().int().nonnegative().nullable().optional(),
});

export const updateWalletSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  targetAmountKobo: z.number().int().nonnegative().nullable().optional(),
});

export const resolveAccountSchema = z.object({
  bankCode: z.string().trim().min(3).max(10),
  accountNumber: z
    .string()
    .trim()
    .regex(/^\d{10}$/, "Nigerian bank account number must be 10 digits"),
});

export const createBeneficiarySchema = z.object({
  nickname: z.string().trim().min(2, "Nickname is required").max(80),
  bankCode: z.string().trim().min(3).max(10),
  bankName: z.string().trim().min(2).max(120),
  accountNumber: z
    .string()
    .trim()
    .regex(/^\d{10}$/, "Account number must be 10 digits"),
  accountName: z.string().trim().min(2).max(160).optional(),
});

export const createSplitRuleSchema = z
  .object({
    name: z.string().trim().min(2, "Rule name is required").max(100),
    priority: z.number().int().min(1).max(1000).optional(),
    allocationType: allocationTypeSchema,
    fixedAmountKobo: z.number().int().positive().nullable().optional(),
    percentageBps: z.number().int().min(1).max(BPS_MAX).nullable().optional(),
    destinationType: destinationTypeSchema,
    destinationWalletId: z.string().uuid().nullable().optional(),
    destinationBeneficiaryId: z.string().uuid().nullable().optional(),
    isActive: z.boolean().default(true),
  })
  .superRefine((val, ctx) => {
    if (val.allocationType === "FIXED" && (!val.fixedAmountKobo || val.fixedAmountKobo <= 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "fixedAmountKobo must be a positive integer for FIXED rules",
        path: ["fixedAmountKobo"],
      });
    }
    if (
      val.allocationType === "PERCENTAGE" &&
      (!val.percentageBps || val.percentageBps <= 0 || val.percentageBps > BPS_MAX)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `percentageBps must be between 1 and ${BPS_MAX} for PERCENTAGE rules`,
        path: ["percentageBps"],
      });
    }
    if (val.destinationType === "WALLET" && !val.destinationWalletId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "destinationWalletId is required for WALLET destinations",
        path: ["destinationWalletId"],
      });
    }
    if (val.destinationType === "BENEFICIARY" && !val.destinationBeneficiaryId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "destinationBeneficiaryId is required for BENEFICIARY destinations",
        path: ["destinationBeneficiaryId"],
      });
    }
  });

export const updateSplitRuleSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  priority: z.number().int().min(1).max(1000).optional(),
  allocationType: allocationTypeSchema.optional(),
  fixedAmountKobo: z.number().int().positive().nullable().optional(),
  percentageBps: z.number().int().min(1).max(BPS_MAX).nullable().optional(),
  destinationType: destinationTypeSchema.optional(),
  destinationWalletId: z.string().uuid().nullable().optional(),
  destinationBeneficiaryId: z.string().uuid().nullable().optional(),
  isActive: z.boolean().optional(),
});

export const reorderSplitRulesSchema = z.object({
  orderedIds: z.array(z.string().uuid()).min(1),
});

export const previewSplitSchema = z.object({
  incomingAmountKobo: z.number().int().positive("Sample salary must be greater than zero"),
});

export const executeSplitSchema = z.object({
  amountKobo: z.number().int().positive().optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const simulatePayInSchema = z.object({
  amountKobo: z.number().int().positive("Pay-in amount must be positive"),
  senderName: z.string().trim().min(2).max(120).default("Acme Payroll Ltd"),
  reference: z.string().trim().min(4).max(100).optional(),
  triggerAutoSplit: z.boolean().optional(),
});

export const updateScheduleSchema = z.object({
  autoSplitEnabled: z.boolean().optional(),
  payCycleFrequency: payCycleFrequencySchema.optional(),
  nextPayCycleAt: z.string().datetime().nullable().optional(),
});

export const directPayoutSchema = z.object({
  amountKobo: z.number().int().positive("Payout amount must be positive"),
  narration: z.string().trim().min(2).max(120).default("PaySplit Disbursement"),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});
