import type { BankDto } from "@paysplit/shared";

export const NIGERIAN_BANKS: BankDto[] = [
  { code: "044", name: "Access Bank" },
  { code: "011", name: "First Bank of Nigeria" },
  { code: "058", name: "Guaranty Trust Bank (GTBank)" },
  { code: "033", name: "United Bank for Africa (UBA)" },
  { code: "057", name: "Zenith Bank" },
  { code: "070", name: "Fidelity Bank" },
  { code: "221", name: "Stanbic IBTC Bank" },
  { code: "232", name: "Sterling Bank" },
  { code: "035", name: "Wema Bank" },
  { code: "101", name: "Providus Bank" },
  { code: "50211", name: "Kuda Microfinance Bank" },
  { code: "50515", name: "Moniepoint MFB" },
  { code: "999992", name: "OPay Digital Services" },
  { code: "999991", name: "PalmPay" },
];

export interface VirtualAccountResult {
  accountNumber: string;
  bankName: string;
  accountName: string;
  reference: string;
}

export interface ResolvedAccountResult {
  accountNumber: string;
  accountName: string;
  bankCode: string;
  bankName: string;
}

export interface TransferRequest {
  idempotencyKey: string;
  amountKobo: number;
  bankCode: string;
  accountNumber: string;
  accountName: string;
  narration: string;
}

export interface TransferResult {
  providerReference: string;
  status: "SUCCEEDED" | "FAILED";
  failureReason?: string;
}

export interface PaymentProvider {
  readonly name: string;
  listBanks(): Promise<BankDto[]>;
  resolveAccount(bankCode: string, accountNumber: string): Promise<ResolvedAccountResult>;
  createVirtualAccount(input: {
    userId: string;
    email: string;
    firstName: string;
    lastName: string;
    phone?: string | null;
  }): Promise<VirtualAccountResult>;
  initiateTransfer(input: TransferRequest): Promise<TransferResult>;
  verifyWebhookSignature(rawBody: string, signatureHeader: string | undefined): boolean;
}
