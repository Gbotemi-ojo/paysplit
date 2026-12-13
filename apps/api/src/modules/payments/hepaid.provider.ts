import crypto from "node:crypto";
import type { BankDto } from "@paysplit/shared";
import { env } from "../../config/env.js";
import { hmacSha256Hex, timingSafeEqualHex } from "../../lib/crypto.js";
import { BadRequestError, UpstreamError } from "../../lib/errors.js";
import {
  NIGERIAN_BANKS,
  type PaymentProvider,
  type ResolvedAccountResult,
  type TransferRequest,
  type TransferResult,
  type VirtualAccountResult,
} from "./payment.provider.js";

export interface HePaidConfig {
  baseUrl: string;
  secretKey: string;
  webhookSecret: string;
  fetchImpl?: typeof fetch;
}

function deterministicAccountDigits(seed: string): string {
  const hash = crypto.createHash("sha256").update(seed).digest("hex");
  let digits = "99";
  for (const ch of hash) {
    if (digits.length >= 10) break;
    digits += String(parseInt(ch, 16) % 10);
  }
  return digits.slice(0, 10);
}

export class HePaidPaymentProvider implements PaymentProvider {
  public readonly name = "hepaid";
  private readonly baseUrl: string;
  private readonly secretKey: string;
  private readonly webhookSecret: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config?: Partial<HePaidConfig>) {
    this.baseUrl = (config?.baseUrl ?? env.HEPAID_BASE_URL).replace(/\/+$/, "");
    this.secretKey = config?.secretKey ?? env.HEPAID_SECRET_KEY;
    this.webhookSecret = config?.webhookSecret ?? env.HEPAID_WEBHOOK_SECRET;
    this.fetchImpl = config?.fetchImpl ?? fetch;
  }

  private hasLiveSandboxCredentials(): boolean {
    return Boolean(this.secretKey && !this.secretKey.startsWith("your_"));
  }

  async listBanks(): Promise<BankDto[]> {
    if (!this.hasLiveSandboxCredentials()) {
      return NIGERIAN_BANKS;
    }

    try {
      const res = await this.fetchImpl(`${this.baseUrl}/v1/banks`, {
        headers: { Authorization: `Bearer ${this.secretKey}` },
      });
      if (!res.ok) return NIGERIAN_BANKS;
      const body = (await res.json()) as { data?: Array<{ code: string; name: string }> };
      if (Array.isArray(body.data) && body.data.length > 0) {
        return body.data.map((b) => ({ code: b.code, name: b.name }));
      }
      return NIGERIAN_BANKS;
    } catch {
      return NIGERIAN_BANKS;
    }
  }

  async resolveAccount(bankCode: string, accountNumber: string): Promise<ResolvedAccountResult> {
    if (!/^\d{10}$/.test(accountNumber)) {
      throw new BadRequestError("Account number must be exactly 10 digits", "INVALID_ACCOUNT");
    }

    const bank = NIGERIAN_BANKS.find((b) => b.code === bankCode);
    const bankName = bank?.name ?? `Bank (${bankCode})`;

    if (this.hasLiveSandboxCredentials()) {
      const res = await this.fetchImpl(
        `${this.baseUrl}/v1/banks/resolve?bank_code=${encodeURIComponent(bankCode)}&account_number=${encodeURIComponent(accountNumber)}`,
        { headers: { Authorization: `Bearer ${this.secretKey}` } },
      );
      if (res.ok) {
        const body = (await res.json()) as { data?: { account_name?: string } };
        if (body.data?.account_name) {
          return {
            accountNumber,
            accountName: body.data.account_name,
            bankCode,
            bankName,
          };
        }
      }
    }

    // Deterministic sandbox account resolution
    const suffix = accountNumber.slice(-4);
    return {
      accountNumber,
      accountName: `PAYSPLIT BENEFICIARY ${suffix}`,
      bankCode,
      bankName,
    };
  }

  async createVirtualAccount(input: {
    userId: string;
    email: string;
    firstName: string;
    lastName: string;
    phone?: string | null;
  }): Promise<VirtualAccountResult> {
    const accountName = `PaySplit - ${input.firstName} ${input.lastName}`.toUpperCase();

    if (this.hasLiveSandboxCredentials()) {
      const res = await this.fetchImpl(`${this.baseUrl}/v1/virtual-accounts`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.secretKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          customer_id: input.userId,
          email: input.email,
          first_name: input.firstName,
          last_name: input.lastName,
          phone: input.phone ?? undefined,
        }),
      });
      if (res.ok) {
        const body = (await res.json()) as {
          data?: {
            account_number?: string;
            bank_name?: string;
            account_name?: string;
            reference?: string;
          };
        };
        if (body.data?.account_number) {
          return {
            accountNumber: body.data.account_number,
            bankName: body.data.bank_name ?? "HePaid Virtual Bank (Providus)",
            accountName: body.data.account_name ?? accountName,
            reference: body.data.reference ?? `hp_va_${input.userId.slice(0, 12)}`,
          };
        }
      }
    }

    return {
      accountNumber: deterministicAccountDigits(`hepaid:${input.userId}`),
      bankName: "Providus Bank (HePaid Sandbox)",
      accountName,
      reference: `hp_va_${input.userId.slice(0, 12)}`,
    };
  }

  async initiateTransfer(input: TransferRequest): Promise<TransferResult> {
    if (this.hasLiveSandboxCredentials()) {
      const res = await this.fetchImpl(`${this.baseUrl}/v1/transfers`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.secretKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": input.idempotencyKey,
        },
        body: JSON.stringify({
          amount_kobo: input.amountKobo,
          bank_code: input.bankCode,
          account_number: input.accountNumber,
          account_name: input.accountName,
          narration: input.narration,
          reference: input.idempotencyKey,
        }),
      });

      const body = (await res.json().catch(() => ({}))) as {
        data?: { reference?: string; status?: string };
        message?: string;
      };

      if (!res.ok) {
        return {
          providerReference: `hp_fail_${crypto.randomBytes(6).toString("hex")}`,
          status: "FAILED",
          failureReason: body.message ?? `HePaid transfer failed (${res.status})`,
        };
      }

      return {
        providerReference: body.data?.reference ?? `hp_tr_${crypto.randomBytes(8).toString("hex")}`,
        status: "SUCCEEDED",
      };
    }

    // Deterministic sandbox transfer execution
    const refHash = crypto
      .createHash("sha256")
      .update(input.idempotencyKey)
      .digest("hex")
      .slice(0, 16);
    return {
      providerReference: `hp_sbx_${refHash}`,
      status: "SUCCEEDED",
    };
  }

  verifyWebhookSignature(rawBody: string, signatureHeader: string | undefined): boolean {
    if (!signatureHeader || !this.webhookSecret) {
      return false;
    }
    const expected = hmacSha256Hex(this.webhookSecret, rawBody);
    const cleaned = signatureHeader.replace(/^sha256=/i, "").trim();
    return timingSafeEqualHex(expected, cleaned);
  }
}

export class PaystackPaymentProvider implements PaymentProvider {
  public readonly name = "paystack";
  private readonly baseUrl: string;
  private readonly secretKey: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config?: { baseUrl?: string; secretKey?: string; fetchImpl?: typeof fetch }) {
    this.baseUrl = (config?.baseUrl ?? env.PAYSTACK_BASE_URL).replace(/\/+$/, "");
    this.secretKey = config?.secretKey ?? env.PAYSTACK_SECRET_KEY;
    this.fetchImpl = config?.fetchImpl ?? fetch;
  }

  async listBanks(): Promise<BankDto[]> {
    return NIGERIAN_BANKS;
  }

  async resolveAccount(bankCode: string, accountNumber: string): Promise<ResolvedAccountResult> {
    if (!this.secretKey) {
      throw new UpstreamError("Paystack secret key not configured", "PAYSTACK_NOT_CONFIGURED");
    }
    const res = await this.fetchImpl(
      `${this.baseUrl}/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`,
      { headers: { Authorization: `Bearer ${this.secretKey}` } },
    );
    const body = (await res.json()) as { status?: boolean; data?: { account_name?: string }; message?: string };
    if (!res.ok || !body.status || !body.data?.account_name) {
      throw new BadRequestError(body.message ?? "Could not resolve bank account");
    }
    const bank = NIGERIAN_BANKS.find((b) => b.code === bankCode);
    return {
      accountNumber,
      accountName: body.data.account_name,
      bankCode,
      bankName: bank?.name ?? `Bank (${bankCode})`,
    };
  }

  async createVirtualAccount(input: {
    userId: string;
    firstName: string;
    lastName: string;
  }): Promise<VirtualAccountResult> {
    return {
      accountNumber: deterministicAccountDigits(`paystack:${input.userId}`),
      bankName: "Wema Bank (Paystack Sandbox)",
      accountName: `PaySplit - ${input.firstName} ${input.lastName}`.toUpperCase(),
      reference: `ps_va_${input.userId.slice(0, 12)}`,
    };
  }

  async initiateTransfer(input: TransferRequest): Promise<TransferResult> {
    const refHash = crypto
      .createHash("sha256")
      .update(input.idempotencyKey)
      .digest("hex")
      .slice(0, 16);
    return {
      providerReference: `ps_sbx_${refHash}`,
      status: "SUCCEEDED",
    };
  }

  verifyWebhookSignature(rawBody: string, signatureHeader: string | undefined): boolean {
    if (!signatureHeader || !this.secretKey) return false;
    const expected = crypto.createHmac("sha512", this.secretKey).update(rawBody).digest("hex");
    return timingSafeEqualHex(expected, signatureHeader.trim());
  }
}

export function createDefaultPaymentProvider(): PaymentProvider {
  if (!env.HEPAID_SECRET_KEY && env.PAYSTACK_SECRET_KEY) {
    return new PaystackPaymentProvider();
  }
  return new HePaidPaymentProvider();
}
