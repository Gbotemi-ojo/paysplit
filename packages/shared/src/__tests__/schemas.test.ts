import { describe, expect, it } from "vitest";
import {
  createBeneficiarySchema,
  createSplitRuleSchema,
  signupSchema,
  submitKycSchema,
} from "../schemas.js";

describe("shared zod schemas", () => {
  it("validates signup payload and enforces password rules", () => {
    const valid = signupSchema.safeParse({
      email: "ada@paysplit.ng",
      password: "Password123!",
      firstName: "Ada",
      lastName: "Okafor",
      phone: "08012345678",
    });
    expect(valid.success).toBe(true);

    const weak = signupSchema.safeParse({
      email: "ada@paysplit.ng",
      password: "password",
      firstName: "Ada",
      lastName: "Okafor",
    });
    expect(weak.success).toBe(false);
  });

  it("requires at least NIN or BVN (11 digits) plus selfie for KYC submission", () => {
    expect(
      submitKycSchema.safeParse({
        nin: "70123456789",
        selfieImage: "base64_encoded_selfie_payload_string_1234567890",
      }).success,
    ).toBe(true);

    expect(
      submitKycSchema.safeParse({
        bvn: "22222222222",
        selfieImage: "base64_encoded_selfie_payload_string_1234567890",
      }).success,
    ).toBe(true);

    expect(
      submitKycSchema.safeParse({
        nin: "12345",
        selfieImage: "base64_encoded_selfie_payload_string_1234567890",
      }).success,
    ).toBe(false);

    expect(
      submitKycSchema.safeParse({
        selfieImage: "base64_encoded_selfie_payload_string_1234567890",
      }).success,
    ).toBe(false);
  });

  it("validates 10-digit Nigerian bank account numbers for beneficiaries", () => {
    expect(
      createBeneficiarySchema.safeParse({
        nickname: "Landlord",
        bankCode: "058",
        bankName: "GTBank",
        accountNumber: "0123456789",
      }).success,
    ).toBe(true);

    expect(
      createBeneficiarySchema.safeParse({
        nickname: "Bad Account",
        bankCode: "058",
        bankName: "GTBank",
        accountNumber: "12345",
      }).success,
    ).toBe(false);
  });

  it("enforces FIXED vs PERCENTAGE and WALLET vs BENEFICIARY split rule invariants", () => {
    expect(
      createSplitRuleSchema.safeParse({
        name: "Rent",
        allocationType: "FIXED",
        fixedAmountKobo: 5_000_000,
        destinationType: "WALLET",
        destinationWalletId: "550e8400-e29b-41d4-a716-446655440000",
      }).success,
    ).toBe(true);

    expect(
      createSplitRuleSchema.safeParse({
        name: "Missing Wallet",
        allocationType: "FIXED",
        fixedAmountKobo: 5_000_000,
        destinationType: "WALLET",
      }).success,
    ).toBe(false);

    expect(
      createSplitRuleSchema.safeParse({
        name: "Over 100%",
        allocationType: "PERCENTAGE",
        percentageBps: 10_001,
        destinationType: "BENEFICIARY",
        destinationBeneficiaryId: "550e8400-e29b-41d4-a716-446655440000",
      }).success,
    ).toBe(false);
  });
});
