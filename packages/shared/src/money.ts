import type {
  SplitAllocationItem,
  SplitAllocationResult,
  SplitRuleInput,
} from "./types.js";

export const KOBO_PER_NAIRA = 100;
export const BPS_MAX = 10_000; // 100.00%

export class MoneyMathError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "MoneyMathError";
    this.code = code;
  }
}

export function assertSafeNonNegativeKobo(amountKobo: number, label = "amountKobo"): number {
  if (!Number.isSafeInteger(amountKobo) || amountKobo < 0) {
    throw new MoneyMathError(
      "INVALID_KOBO_AMOUNT",
      `${label} must be a non-negative safe integer in kobo (received ${String(amountKobo)})`,
    );
  }
  return amountKobo;
}

export function assertPositiveKobo(amountKobo: number, label = "amountKobo"): number {
  assertSafeNonNegativeKobo(amountKobo, label);
  if (amountKobo <= 0) {
    throw new MoneyMathError("NON_POSITIVE_KOBO", `${label} must be greater than zero`);
  }
  return amountKobo;
}

/**
 * Converts a Naira string or number (up to 2 decimal places) to exact integer kobo
 * without binary floating-point rounding drift.
 */
export function nairaToKobo(naira: number | string): number {
  const raw = typeof naira === "number" ? naira.toString() : naira.trim().replaceAll(",", "");
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
    throw new MoneyMathError(
      "INVALID_NAIRA_FORMAT",
      `Invalid Naira amount "${raw}". Expected a non-negative number with at most 2 decimal places.`,
    );
  }

  const [wholePart = "0", fracPart = ""] = raw.split(".");
  const paddedFrac = (fracPart + "00").slice(0, 2);
  const koboBig = BigInt(wholePart) * 100n + BigInt(paddedFrac);

  if (koboBig > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new MoneyMathError("AMOUNT_OVERFLOW", "Amount exceeds Number.MAX_SAFE_INTEGER kobo");
  }

  return Number(koboBig);
}

export function koboToNairaString(kobo: number): string {
  const isNegative = kobo < 0;
  const abs = Math.abs(kobo);
  if (!Number.isSafeInteger(abs)) {
    throw new MoneyMathError("INVALID_KOBO_AMOUNT", "kobo must be a safe integer");
  }
  const whole = Math.floor(abs / KOBO_PER_NAIRA);
  const frac = String(abs % KOBO_PER_NAIRA).padStart(2, "0");
  return `${isNegative ? "-" : ""}${whole}.${frac}`;
}

export function formatNaira(kobo: number): string {
  const isNegative = kobo < 0;
  const abs = Math.abs(kobo);
  if (!Number.isSafeInteger(abs)) {
    throw new MoneyMathError("INVALID_KOBO_AMOUNT", "kobo must be a safe integer");
  }
  const whole = Math.floor(abs / KOBO_PER_NAIRA);
  const frac = String(abs % KOBO_PER_NAIRA).padStart(2, "0");
  const formattedWhole = whole.toLocaleString("en-NG");
  return `${isNegative ? "-" : ""}₦${formattedWhole}.${frac}`;
}

export function percentToBps(percent: number): number {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    throw new MoneyMathError(
      "INVALID_PERCENTAGE",
      `Percentage must be between 0 and 100 (received ${String(percent)})`,
    );
  }
  return Math.round(percent * 100);
}

export function bpsToPercent(bps: number): number {
  if (!Number.isSafeInteger(bps) || bps < 0 || bps > BPS_MAX) {
    throw new MoneyMathError(
      "INVALID_BPS",
      `Basis points must be an integer between 0 and ${BPS_MAX}`,
    );
  }
  return bps / 100;
}

/**
 * Deterministic floor division in BigInt so rounding never leaks or overflows.
 */
export function calculatePercentageKobo(baseKobo: number, percentageBps: number): number {
  assertSafeNonNegativeKobo(baseKobo, "baseKobo");
  if (!Number.isSafeInteger(percentageBps) || percentageBps < 0 || percentageBps > BPS_MAX) {
    throw new MoneyMathError(
      "INVALID_BPS",
      `percentageBps must be an integer between 0 and ${BPS_MAX}`,
    );
  }
  const result = (BigInt(baseKobo) * BigInt(percentageBps)) / BigInt(BPS_MAX);
  if (result > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new MoneyMathError("AMOUNT_OVERFLOW", "Calculated allocation exceeds safe integer");
  }
  return Number(result);
}

export function validateSplitRuleSet(rules: SplitRuleInput[]): {
  valid: boolean;
  totalPercentageBps: number;
  totalFixedKobo: number;
  errors: string[];
} {
  const errors: string[] = [];
  const seenIds = new Set<string>();
  let totalPercentageBps = 0;
  let totalFixedKobo = 0;

  for (const rule of rules) {
    if (seenIds.has(rule.id)) {
      errors.push(`Duplicate rule id: ${rule.id}`);
    }
    seenIds.add(rule.id);

    if (!rule.isActive) {
      continue;
    }

    if (rule.allocationType === "FIXED") {
      const amount = rule.fixedAmountKobo;
      if (amount == null || !Number.isSafeInteger(amount) || amount <= 0) {
        errors.push(`Rule "${rule.name}" must have a positive integer fixedAmountKobo`);
      } else {
        totalFixedKobo += amount;
      }
    } else if (rule.allocationType === "PERCENTAGE") {
      const bps = rule.percentageBps;
      if (bps == null || !Number.isSafeInteger(bps) || bps <= 0 || bps > BPS_MAX) {
        errors.push(`Rule "${rule.name}" must have percentageBps between 1 and ${BPS_MAX}`);
      } else {
        totalPercentageBps += bps;
      }
    } else {
      errors.push(`Rule "${rule.name}" has invalid allocationType`);
    }
  }

  if (totalPercentageBps > BPS_MAX) {
    errors.push(
      `Total percentage allocation (${(totalPercentageBps / 100).toFixed(2)}%) exceeds 100.00%`,
    );
  }

  return {
    valid: errors.length === 0,
    totalPercentageBps,
    totalFixedKobo,
    errors,
  };
}

/**
 * Computes exact integer kobo split allocations in priority order.
 * Invariant guaranteed: SUM(allocations.amountKobo) + remainderKobo === incomingAmountKobo
 * Leftover / rounding remainder kobo always stays in the user's primary collection wallet.
 */
export function calculateSplitAllocation(
  incomingAmountKobo: number,
  rules: SplitRuleInput[],
): SplitAllocationResult {
  assertPositiveKobo(incomingAmountKobo, "incomingAmountKobo");

  const validation = validateSplitRuleSet(rules);
  if (!validation.valid) {
    throw new MoneyMathError("INVALID_SPLIT_RULES", validation.errors.join("; "));
  }

  const activeRules = rules
    .filter((r) => r.isActive)
    .slice()
    .sort((a, b) => (a.priority !== b.priority ? a.priority - b.priority : a.id.localeCompare(b.id)));

  const allocations: SplitAllocationItem[] = [];
  let totalAllocatedKobo = 0;

  for (const rule of activeRules) {
    let amountKobo = 0;

    if (rule.allocationType === "FIXED") {
      amountKobo = rule.fixedAmountKobo ?? 0;
    } else {
      amountKobo = calculatePercentageKobo(incomingAmountKobo, rule.percentageBps ?? 0);
    }

    totalAllocatedKobo += amountKobo;

    if (totalAllocatedKobo > incomingAmountKobo) {
      throw new MoneyMathError(
        "ALLOCATION_EXCEEDS_INPUT",
        `Total allocated (${formatNaira(totalAllocatedKobo)}) exceeds incoming amount (${formatNaira(incomingAmountKobo)}) at rule "${rule.name}"`,
      );
    }

    const effectivePercentageBps = Number(
      (BigInt(amountKobo) * BigInt(BPS_MAX)) / BigInt(incomingAmountKobo),
    );

    allocations.push({
      ruleId: rule.id,
      ruleName: rule.name,
      priority: rule.priority,
      allocationType: rule.allocationType,
      destinationType: rule.destinationType,
      destinationWalletId: rule.destinationWalletId ?? null,
      destinationBeneficiaryId: rule.destinationBeneficiaryId ?? null,
      destinationLabel: rule.destinationLabel ?? rule.name,
      amountKobo,
      effectivePercentageBps,
    });
  }

  const remainderKobo = incomingAmountKobo - totalAllocatedKobo;

  // Hard conservation invariant check
  const summed = allocations.reduce((acc, item) => acc + item.amountKobo, 0);
  if (summed + remainderKobo !== incomingAmountKobo || remainderKobo < 0) {
    throw new MoneyMathError(
      "CONSERVATION_INVARIANT_VIOLATION",
      "Money conservation invariant failed during split calculation",
    );
  }

  return {
    incomingAmountKobo,
    totalAllocatedKobo,
    remainderKobo,
    allocations,
  };
}

export function buildSplitRunIdempotencyKey(scope: string, uniqueId: string): string {
  return `split_run:${scope}:${uniqueId}`;
}

export function buildSplitLegIdempotencyKey(splitRunId: string, splitRuleId: string): string {
  return `split_run:${splitRunId}:rule:${splitRuleId}`;
}
