import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../../..");

// Load root .env first, then allow local apps/api/.env overrides
dotenv.config({ path: path.join(repoRoot, ".env") });
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  APP_URL: z.string().url().default("http://localhost:5173"),
  API_URL: z.string().url().default("http://localhost:4000"),

  DATABASE_URL: z.string().default("postgresql://postgres:password@127.0.0.1:5433/paysplit"),
  TEST_DATABASE_URL: z.string().default("postgresql://postgres:password@127.0.0.1:5433/paysplit_test"),
  CRON_SECRET: z.string().default(""),

  JWT_ACCESS_SECRET: z
    .string()
    .min(16)
    .default("dev_paysplit_access_secret_key_change_in_prod_32bytes"),
  JWT_REFRESH_SECRET: z
    .string()
    .min(16)
    .default("dev_paysplit_refresh_secret_key_change_in_prod_32bytes"),
  JWT_ACCESS_EXPIRES_IN: z.string().default("15m"),
  JWT_REFRESH_EXPIRES_IN: z.string().default("7d"),

  // 32-byte hex key (64 hex chars) for AES-256-GCM encryption of NIN/BVN at rest
  KYC_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, "KYC_ENCRYPTION_KEY must be a 64-char hex string (32 bytes)")
    .default("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"),
  KYC_HASH_PEPPER: z.string().min(8).default("paysplit_dev_kyc_hmac_pepper_change_me"),

  // Dojah Sandbox / Live KYC
  DOJAH_BASE_URL: z.string().url().default("https://sandbox.dojah.io"),
  DOJAH_APP_ID: z.string().default(""),
  DOJAH_PUBLIC_KEY: z.string().default(""),
  DOJAH_SECRET_KEY: z.string().default(""),

  // HePaid Sandbox Payments
  HEPAID_BASE_URL: z
    .string()
    .url()
    .default("https://hepaid-be-dev-14573850302.europe-west1.run.app/v1"),
  HEPAID_SECRET_KEY: z.string().default(""),
  HEPAID_WEBHOOK_SECRET: z.string().default("hepaid_sandbox_webhook_secret"),

  // Paystack Sandbox Fallback
  PAYSTACK_BASE_URL: z.string().url().default("https://api.paystack.co"),
  PAYSTACK_SECRET_KEY: z.string().default(""),

  // ZeptoMail SMTP
  SMTP_HOST: z.string().default("smtp.zeptomail.com"),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_SECURE: z
    .string()
    .transform((v) => v !== "false")
    .default("true"),
  SMTP_USER: z.string().default(""),
  SMTP_PASS: z.string().default(""),
  SMTP_FROM: z.string().default("PaySplit <noreply@talentnation.ai>"),

  ENABLE_CRON_SCHEDULER: z
    .string()
    .transform((v) => v === "true")
    .default("false"),
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(overrides: Record<string, string | undefined> = {}): AppEnv {
  const merged = { ...process.env, ...overrides };
  // Automatically support Vercel Neon/Supabase POSTGRES_URL when DATABASE_URL is unset
  if (!merged.DATABASE_URL && merged.POSTGRES_URL) {
    merged.DATABASE_URL = merged.POSTGRES_URL;
  }
  return envSchema.parse(merged);
}

export const env: AppEnv = loadEnv();
