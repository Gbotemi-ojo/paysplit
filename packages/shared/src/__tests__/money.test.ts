import { describe, expect, it } from "vitest";
import {
  BPS_MAX,
  MoneyMathError,
  buildSplitLegIdempotencyKey,
  buildSplitRunIdempotencyKey,
  calculatePercentageKobo,
  calculateSplitAllocation,
  formatNaira,
  koboToNairaString,
  nairaToKobo,
  percentToBps,
  validateSplitRuleSet,
  type SplitRuleInput,
} from "../index.js";

describe("kobo money utilities", () => {
  it("converts naira strings and numbers to exact integer kobo without float drift", () => {
    expect(nairaToKobo("19.99")).toBe(1999);
    expect(nairaToKobo(19.99)).toBe(1999);
    expect(nairaToKobo("100,500.75")).toBe(10_050_075);
    expect(nairaToKobo("0.01")).toBe(1);
    expect(nairaToKobo("0")).toBe(0);
    expect(nairaToKobo(500_000)).toBe(50_000_000);
  });

  it("rejects malformed or negative naira values", () => {
    expect(() => nairaToKobo("-10")).toThrow(MoneyMathError);
    expect(() => nairaToKobo("10.123")).toThrow(MoneyMathError);
    expect(() => nairaToKobo("abc")).toThrow(MoneyMathError);
  });

  it("formats kobo cleanly to Naira strings and currency display", () => {
    expect(koboToNairaString(15_000_050)).toBe("150000.50");
    expect(koboToNairaString(5)).toBe("0.05");
    expect(koboToNairaString(-105)).toBe("-1.05");
    expect(formatNaira(15_000_050)).toBe("₦150,000.50");
    expect(formatNaira(0)).toBe("₦0.00");
  });

  it("calculates percentage allocations with deterministic floor rounding in BigInt", () => {
    // 33.33% of 100 kobo = floor(100 * 3333 / 10000) = 33 kobo
    expect(calculatePercentageKobo(100, 3333)).toBe(33);
    // 100% of 10 billion kobo (₦100,000,000.00)
    expect(calculatePercentageKobo(10_000_000_000, BPS_MAX)).toBe(10_000_000_000);
    // 12.5% of ₦1,000,000 (100,000,000 kobo) = ₦125,000 (12,500,000 kobo)
    expect(calculatePercentageKobo(100_000_000, percentToBps(12.5))).toBe(12_500_000);
  });

  it("builds deterministic split run and split leg idempotency keys", () => {
    expect(buildSplitRunIdempotencyKey("monthly", "2026-12")).toBe("split_run:monthly:2026-12");
    expect(buildSplitLegIdempotencyKey("run-1", "rule-9")).toBe("split_run:run-1:rule:rule-9");
  });
});

describe("calculateSplitAllocation", () => {
  it("preserves exact conservation invariant on indivisible 3-way split (remainder stays in collection wallet)", () => {
    const rules: SplitRuleInput[] = [
      {
        id: "r1",
        name: "Rent",
        priority: 1,
        allocationType: "PERCENTAGE",
        percentageBps: 3333,
        destinationType: "WALLET",
        destinationWalletId: "w1",
        isActive: true,
      },
      {
        id: "r2",
        name: "Savings",
        priority: 2,
        allocationType: "PERCENTAGE",
        percentageBps: 3333,
        destinationType: "WALLET",
        destinationWalletId: "w2",
        isActive: true,
      },
      {
        id: "r3",
        name: "Mom",
        priority: 3,
        allocationType: "PERCENTAGE",
        percentageBps: 3334,
        destinationType: "BENEFICIARY",
        destinationBeneficiaryId: "b1",
        isActive: true,
      },
    ];

    const result = calculateSplitAllocation(101, rules);
    expect(result.allocations.map((a) => a.amountKobo)).toEqual([33, 33, 33]);
    expect(result.totalAllocatedKobo).toBe(99);
    expect(result.remainderKobo).toBe(2);
    expect(result.totalAllocatedKobo + result.remainderKobo).toBe(101);
  });

  it("handles mixed fixed and percentage rules sorted by priority and skips inactive rules", () => {
    const rules: SplitRuleInput[] = [
      {
        id: "r-percent",
        name: "Emergency Fund 15%",
        priority: 2,
        allocationType: "PERCENTAGE",
        percentageBps: 1500,
        destinationType: "WALLET",
        destinationWalletId: "w-emergency",
        isActive: true,
      },
      {
        id: "r-fixed",
        name: "House Rent",
        priority: 1,
        allocationType: "FIXED",
        fixedAmountKobo: 10_000_000, // ₦100,000
        destinationType: "BENEFICIARY",
        destinationBeneficiaryId: "b-landlord",
        isActive: true,
      },
      {
        id: "r-inactive",
        name: "Paused Rule",
        priority: 0,
        allocationType: "FIXED",
        fixedAmountKobo: 99_999_999,
        destinationType: "WALLET",
        destinationWalletId: "w-paused",
        isActive: false,
      },
    ];

    // Incoming salary: ₦500,000 (50,000,000 kobo)
    const result = calculateSplitAllocation(50_000_000, rules);
    expect(result.allocations).toHaveLength(2);
    expect(result.allocations[0]?.ruleId).toBe("r-fixed");
    expect(result.allocations[0]?.amountKobo).toBe(10_000_000);
    expect(result.allocations[1]?.ruleId).toBe("r-percent");
    expect(result.allocations[1]?.amountKobo).toBe(7_500_000);
    expect(result.totalAllocatedKobo).toBe(17_500_000);
    expect(result.remainderKobo).toBe(32_500_000);
    expect(result.totalAllocatedKobo + result.remainderKobo).toBe(50_000_000);
  });

  it("rejects rule sets where active percentages exceed 100%", () => {
    const rules: SplitRuleInput[] = [
      {
        id: "r1",
        name: "Rule A",
        priority: 1,
        allocationType: "PERCENTAGE",
        percentageBps: 6000,
        destinationType: "WALLET",
        destinationWalletId: "w1",
        isActive: true,
      },
      {
        id: "r2",
        name: "Rule B",
        priority: 2,
        allocationType: "PERCENTAGE",
        percentageBps: 4001,
        destinationType: "WALLET",
        destinationWalletId: "w2",
        isActive: true,
      },
    ];

    const check = validateSplitRuleSet(rules);
    expect(check.valid).toBe(false);
    expect(check.totalPercentageBps).toBe(10001);
    expect(() => calculateSplitAllocation(100_000, rules)).toThrow(MoneyMathError);
  });

  it("rejects when combined fixed and percentage allocations exceed incoming salary", () => {
    const rules: SplitRuleInput[] = [
      {
        id: "r1",
        name: "Fixed ₦80k",
        priority: 1,
        allocationType: "FIXED",
        fixedAmountKobo: 8_000_000,
        destinationType: "WALLET",
        destinationWalletId: "w1",
        isActive: true,
      },
      {
        id: "r2",
        name: "30% savings",
        priority: 2,
        allocationType: "PERCENTAGE",
        percentageBps: 3000,
        destinationType: "WALLET",
        destinationWalletId: "w2",
        isActive: true,
      },
    ];

    // On ₦100,000, fixed ₦80k + 30% (₦30k) = ₦110k > ₦100k
    expect(() => calculateSplitAllocation(10_000_000, rules)).toThrow(/exceeds incoming amount/i);
  });

  it("maintains strict integer conservation invariant across 200 varied salary amounts", () => {
    const rules: SplitRuleInput[] = [
      {
        id: "a",
        name: "Tax",
        priority: 1,
        allocationType: "PERCENTAGE",
        percentageBps: 750, // 7.5%
        destinationType: "WALLET",
        destinationWalletId: "w1",
        isActive: true,
      },
      {
        id: "b",
        name: "Savings",
        priority: 2,
        allocationType: "PERCENTAGE",
        percentageBps: 2233, // 22.33%
        destinationType: "WALLET",
        destinationWalletId: "w2",
        isActive: true,
      },
      {
        id: "c",
        name: "Family",
        priority: 3,
        allocationType: "PERCENTAGE",
        percentageBps: 1717, // 17.17%
        destinationType: "BENEFICIARY",
        destinationBeneficiaryId: "b1",
        isActive: true,
      },
    ];

    for (let i = 1; i <= 200; i += 1) {
      const salaryKobo = i * 13_337 + (i % 7);
      const res = calculateSplitAllocation(salaryKobo, rules);
      const sum = res.allocations.reduce((acc, leg) => acc + leg.amountKobo, 0);
      expect(Number.isSafeInteger(res.totalAllocatedKobo)).toBe(true);
      expect(Number.isSafeInteger(res.remainderKobo)).toBe(true);
      expect(res.remainderKobo).toBeGreaterThanOrEqual(0);
      expect(sum).toBe(res.totalAllocatedKobo);
      expect(sum + res.remainderKobo).toBe(salaryKobo);
    }
  });
});
