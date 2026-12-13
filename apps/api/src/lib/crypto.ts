import crypto from "node:crypto";
import argon2 from "argon2";
import { env } from "../config/env.js";

const AES_ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19_456,
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

export function hmacSha256Hex(secret: string, value: string): string {
  return crypto.createHmac("sha256", secret).update(value, "utf8").digest("hex");
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateRandomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("hex");
}

function getKycKeyBuffer(hexKey = env.KYC_ENCRYPTION_KEY): Buffer {
  const buf = Buffer.from(hexKey, "hex");
  if (buf.length !== 32) {
    throw new Error("KYC_ENCRYPTION_KEY must decode to exactly 32 bytes");
  }
  return buf;
}

/**
 * Encrypts sensitive PII (NIN / BVN) using authenticated AES-256-GCM.
 * Format: v1:<ivHex>:<authTagHex>:<ciphertextHex>
 */
export function encryptSensitiveValue(plaintext: string, hexKey?: string): string {
  const key = getKycKeyBuffer(hexKey);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(AES_ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSensitiveValue(payload: string, hexKey?: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new Error("Invalid encrypted payload format");
  }
  const [, ivHex, tagHex, ctHex] = parts;
  if (!ivHex || !tagHex || !ctHex) {
    throw new Error("Malformed encrypted payload");
  }
  const key = getKycKeyBuffer(hexKey);
  const decipher = crypto.createDecipheriv(AES_ALGORITHM, key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(ctHex, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function hashSensitiveIdentifier(value: string, pepper = env.KYC_HASH_PEPPER): string {
  return hmacSha256Hex(pepper, value.trim());
}

/**
 * Masks an 11-digit NIN/BVN so only the first 3 and last 3 digits remain visible.
 * Example: 70123456789 -> 701*****789
 */
export function maskIdNumber(value: string): string {
  const digits = value.trim();
  if (digits.length <= 6) {
    return "*".repeat(digits.length);
  }
  return `${digits.slice(0, 3)}${"*".repeat(digits.length - 6)}${digits.slice(-3)}`;
}
