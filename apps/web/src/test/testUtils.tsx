import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import type { UserProfile } from "@paysplit/shared";
import { AuthProvider } from "../context/AuthContext";
import { App } from "../App";

export const mockVerifiedEmailUser: UserProfile = {
  id: "u-1",
  email: "ada@paysplit.ng",
  emailVerified: true,
  firstName: "Ada",
  lastName: "Okafor",
  phone: "+2348012345678",
  kycStatus: "UNVERIFIED",
  autoSplitEnabled: false,
  payCycleFrequency: "MONTHLY",
  nextPayCycleAt: null,
  virtualAccountNumber: "1136907034",
  virtualAccountBank: "Wema bank",
  virtualAccountName: "PaySplit - Ada Okafor",
  createdAt: "2026-12-01T00:00:00.000Z",
};

export const mockUnverifiedEmailUser: UserProfile = {
  ...mockVerifiedEmailUser,
  emailVerified: false,
};

export const mockKycVerifiedUser: UserProfile = {
  ...mockVerifiedEmailUser,
  kycStatus: "VERIFIED",
};

export const defaultHandlers = [
  http.get("/api/v1/auth/me", () => HttpResponse.json({ user: mockVerifiedEmailUser })),
  http.post("/api/v1/auth/logout", () => HttpResponse.json({ message: "Logged out" })),
  http.get("/api/v1/notifications", () =>
    HttpResponse.json({
      notifications: [
        {
          id: "n-1",
          type: "PAYIN_RECEIVED",
          title: "Salary Pay-In Received",
          message: "Received ₦500,000.00 from Employer Ltd",
          isRead: false,
          metadata: null,
          createdAt: "2026-12-10T10:00:00.000Z",
        },
      ],
      unreadCount: 1,
    }),
  ),
  http.post("/api/v1/notifications/read-all", () => HttpResponse.json({ updated: true })),
  http.get("/api/v1/kyc/status", () =>
    HttpResponse.json({
      kycStatus: "UNVERIFIED",
      verifications: [],
    }),
  ),
  http.get("/api/v1/payments/banks", () =>
    HttpResponse.json({
      banks: [
        { code: "058", name: "Guaranty Trust Bank (GTBank)" },
        { code: "044", name: "Access Bank" },
        { code: "50211", name: "Kuda Microfinance Bank" },
        { code: "035", name: "Wema Bank" },
      ],
    }),
  ),
  http.post("/api/v1/payments/resolve-account", () =>
    HttpResponse.json({
      account: {
        bankCode: "058",
        bankName: "Guaranty Trust Bank (GTBank)",
        accountNumber: "0123456789",
        accountName: "PAYSPLIT BENEFICIARY 6789",
      },
    }),
  ),
  http.get("/api/v1/wallets", () =>
    HttpResponse.json({
      wallets: [
        {
          id: "w-col",
          name: "Salary Collection Wallet",
          type: "COLLECTION",
          currency: "NGN",
          balanceKobo: 50_000_000,
          targetAmountKobo: null,
          isPrimary: true,
          createdAt: "2026-12-01T00:00:00.000Z",
        },
        {
          id: "w-sav",
          name: "House Rent",
          type: "SAVINGS",
          currency: "NGN",
          balanceKobo: 10_000_000,
          targetAmountKobo: 120_000_000,
          isPrimary: false,
          createdAt: "2026-12-02T00:00:00.000Z",
        },
      ],
    }),
  ),
  http.get("/api/v1/beneficiaries", () =>
    HttpResponse.json({
      beneficiaries: [
        {
          id: "b-1",
          nickname: "Landlord",
          bankCode: "058",
          bankName: "Guaranty Trust Bank (GTBank)",
          accountNumber: "0123456789",
          accountName: "PAYSPLIT BENEFICIARY 6789",
          isVerified: true,
          createdAt: "2026-12-02T00:00:00.000Z",
        },
      ],
    }),
  ),
  http.get("/api/v1/split-rules", () =>
    HttpResponse.json({
      rules: [
        {
          id: "r-1",
          name: "Fixed Rent",
          priority: 1,
          allocationType: "FIXED",
          fixedAmountKobo: 10_000_000,
          percentageBps: null,
          destinationType: "WALLET",
          destinationWalletId: "w-sav",
          destinationBeneficiaryId: null,
          destinationLabel: "House Rent (Wallet)",
          isActive: true,
          createdAt: "2026-12-02T00:00:00.000Z",
        },
        {
          id: "r-2",
          name: "Emergency 20%",
          priority: 2,
          allocationType: "PERCENTAGE",
          fixedAmountKobo: null,
          percentageBps: 2000,
          destinationType: "WALLET",
          destinationWalletId: "w-sav",
          destinationBeneficiaryId: null,
          destinationLabel: "House Rent (Wallet)",
          isActive: true,
          createdAt: "2026-12-02T00:00:00.000Z",
        },
      ],
      summary: { totalPercentageBps: 2000, totalFixedKobo: 10_000_000 },
    }),
  ),
  http.get("/api/v1/split-runs", () =>
    HttpResponse.json({
      runs: [
        {
          id: "run-abcdef12",
          triggerType: "MANUAL",
          idempotencyKey: "split_run:manual:1",
          sourceWalletId: "w-col",
          totalInputKobo: 50_000_000,
          totalAllocatedKobo: 20_000_000,
          remainderKobo: 30_000_000,
          status: "COMPLETED",
          startedAt: "2026-12-10T10:00:00.000Z",
          completedAt: "2026-12-10T10:00:05.000Z",
          createdAt: "2026-12-10T10:00:00.000Z",
          legs: [
            {
              id: "leg-1",
              splitRunId: "run-abcdef12",
              splitRuleId: "r-1",
              idempotencyKey: "split_run:run-abcdef12:rule:r-1",
              destinationType: "WALLET",
              destinationWalletId: "w-sav",
              destinationBeneficiaryId: null,
              destinationLabel: "House Rent (Wallet)",
              amountKobo: 20_000_000,
              status: "SUCCEEDED",
              providerReference: "internal:ref1",
              failureReason: null,
              attemptCount: 1,
              createdAt: "2026-12-10T10:00:01.000Z",
            },
          ],
        },
      ],
    }),
  ),
  http.get("/api/v1/ledger/statement", () =>
    HttpResponse.json({
      entries: [
        {
          id: "le-1",
          walletId: "w-col",
          entryType: "CREDIT",
          category: "PAYIN",
          amountKobo: 50_000_000,
          balanceBeforeKobo: 0,
          balanceAfterKobo: 50_000_000,
          reference: "payin:hepaid:evt_1",
          splitRunId: null,
          splitLegId: null,
          description: "Salary pay-in from Employer Ltd",
          createdAt: "2026-12-10T09:55:00.000Z",
        },
      ],
    }),
  ),
];

export function renderApp(initialRoute = "/") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialRoute]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
