export type KycStatus = "UNVERIFIED" | "PENDING" | "VERIFIED" | "REJECTED";
export type WalletType = "COLLECTION" | "SAVINGS";
export type AllocationType = "FIXED" | "PERCENTAGE";
export type DestinationType = "WALLET" | "BENEFICIARY";
export type PayCycleFrequency = "NONE" | "DAILY" | "WEEKLY" | "BIWEEKLY" | "MONTHLY";
export type SplitRunTrigger = "MANUAL" | "AUTO_PAYIN" | "SCHEDULED";
export type SplitRunStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "PARTIAL_FAILURE" | "FAILED";
export type SplitLegStatus = "PENDING" | "SUCCEEDED" | "FAILED";
export type LedgerEntryType = "CREDIT" | "DEBIT";
export type LedgerCategory = "PAYIN" | "SPLIT_DEBIT" | "SPLIT_CREDIT" | "PAYOUT" | "REFUND";
export type NotificationType =
  | "PAYIN_RECEIVED"
  | "KYC_UPDATED"
  | "SPLIT_COMPLETED"
  | "TRANSFER_FAILED";

export interface SplitRuleInput {
  id: string;
  name: string;
  priority: number;
  allocationType: AllocationType;
  fixedAmountKobo?: number | null;
  percentageBps?: number | null;
  destinationType: DestinationType;
  destinationWalletId?: string | null;
  destinationBeneficiaryId?: string | null;
  destinationLabel?: string;
  isActive: boolean;
}

export interface SplitAllocationItem {
  ruleId: string;
  ruleName: string;
  priority: number;
  allocationType: AllocationType;
  destinationType: DestinationType;
  destinationWalletId: string | null;
  destinationBeneficiaryId: string | null;
  destinationLabel: string;
  amountKobo: number;
  effectivePercentageBps: number;
}

export interface SplitAllocationResult {
  incomingAmountKobo: number;
  totalAllocatedKobo: number;
  remainderKobo: number;
  allocations: SplitAllocationItem[];
}

export interface UserProfile {
  id: string;
  email: string;
  emailVerified: boolean;
  firstName: string;
  lastName: string;
  phone: string | null;
  kycStatus: KycStatus;
  autoSplitEnabled: boolean;
  payCycleFrequency: PayCycleFrequency;
  nextPayCycleAt: string | null;
  virtualAccountNumber: string | null;
  virtualAccountBank: string | null;
  virtualAccountName: string | null;
  createdAt: string;
}

export interface WalletDto {
  id: string;
  name: string;
  type: WalletType;
  currency: string;
  balanceKobo: number;
  targetAmountKobo: number | null;
  isPrimary: boolean;
  createdAt: string;
}

export interface BeneficiaryDto {
  id: string;
  nickname: string;
  bankCode: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
  isVerified: boolean;
  createdAt: string;
}

export interface SplitRuleDto {
  id: string;
  name: string;
  priority: number;
  allocationType: AllocationType;
  fixedAmountKobo: number | null;
  percentageBps: number | null;
  destinationType: DestinationType;
  destinationWalletId: string | null;
  destinationBeneficiaryId: string | null;
  destinationLabel?: string;
  isActive: boolean;
  createdAt: string;
}

export interface SplitLegDto {
  id: string;
  splitRunId: string;
  splitRuleId: string | null;
  idempotencyKey: string;
  destinationType: DestinationType;
  destinationWalletId: string | null;
  destinationBeneficiaryId: string | null;
  destinationLabel: string;
  amountKobo: number;
  status: SplitLegStatus;
  providerReference: string | null;
  failureReason: string | null;
  attemptCount: number;
  createdAt: string;
}

export interface SplitRunDto {
  id: string;
  triggerType: SplitRunTrigger;
  idempotencyKey: string;
  sourceWalletId: string;
  totalInputKobo: number;
  totalAllocatedKobo: number;
  remainderKobo: number;
  status: SplitRunStatus;
  startedAt: string;
  completedAt: string | null;
  createdAt: string;
  legs?: SplitLegDto[];
}

export interface LedgerEntryDto {
  id: string;
  walletId: string;
  entryType: LedgerEntryType;
  category: LedgerCategory;
  amountKobo: number;
  balanceBeforeKobo: number;
  balanceAfterKobo: number;
  reference: string;
  splitRunId: string | null;
  splitLegId: string | null;
  description: string;
  createdAt: string;
}

export interface NotificationDto {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  isRead: boolean;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface BankDto {
  code: string;
  name: string;
}
