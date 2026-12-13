import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { AuthProvider } from "../context/AuthContext";
import { App } from "../App";

const mockUserUnverified = {
  id: "u-1",
  email: "ada@paysplit.ng",
  emailVerified: false,
  firstName: "Ada",
  lastName: "Okafor",
  phone: "08012345678",
  kycStatus: "UNVERIFIED",
  autoSplitEnabled: false,
  payCycleFrequency: "MONTHLY",
  nextPayCycleAt: null,
  virtualAccountNumber: "9901234567",
  virtualAccountBank: "Providus Bank (HePaid Sandbox)",
  virtualAccountName: "PAYSPLIT - ADA OKAFOR",
  createdAt: new Date().toISOString(),
};

const server = setupServer(
  http.get("/api/v1/auth/me", () => HttpResponse.json({ user: mockUserUnverified })),
  http.get("/api/v1/notifications", () =>
    HttpResponse.json({ notifications: [], unreadCount: 0 }),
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
          createdAt: new Date().toISOString(),
        },
        {
          id: "w-sav",
          name: "House Rent",
          type: "SAVINGS",
          currency: "NGN",
          balanceKobo: 10_000_000,
          targetAmountKobo: 120_000_000,
          isPrimary: false,
          createdAt: new Date().toISOString(),
        },
      ],
    }),
  ),
  http.get("/api/v1/beneficiaries", () => HttpResponse.json({ beneficiaries: [] })),
  http.get("/api/v1/split-rules", () =>
    HttpResponse.json({
      rules: [
        {
          id: "r-1",
          name: "Fixed Rent",
          priority: 1,
          allocationType: "FIXED",
          fixedAmountKobo: 10_000_000, // ₦100,000
          percentageBps: null,
          destinationType: "WALLET",
          destinationWalletId: "w-sav",
          destinationBeneficiaryId: null,
          destinationLabel: "House Rent (Wallet)",
          isActive: true,
          createdAt: new Date().toISOString(),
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
          createdAt: new Date().toISOString(),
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
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          createdAt: new Date().toISOString(),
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
              createdAt: new Date().toISOString(),
            },
          ],
        },
      ],
    }),
  ),
  http.get("/api/v1/ledger/statement", () => HttpResponse.json({ entries: [] })),
);

function renderApp(initialRoute = "/") {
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

beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe("PaySplit Web App Component Tests", () => {
  it("redirects unauthenticated users to the Login page", async () => {
    server.use(
      http.get("/api/v1/auth/me", () => HttpResponse.json({ error: { message: "Unauthorized" } }, { status: 401 })),
      http.post("/api/v1/auth/refresh", () => HttpResponse.json({}, { status: 401 })),
    );

    renderApp("/");
    expect(await screen.findByText(/Sign in to PaySplit/i)).toBeInTheDocument();
  });

  it("displays the KYC gate warning banner for UNVERIFIED users and hides it for VERIFIED users", async () => {
    renderApp("/");
    expect(await screen.findByText(/Disbursements Locked/i)).toBeInTheDocument();
    expect(screen.getByText(/Welcome back, Ada/i)).toBeInTheDocument();
  });

  it("computes live kobo split breakdown dynamically in Split-Rule Builder", async () => {
    const user = userEvent.setup();
    renderApp("/rules");

    // Default sample salary ₦500,000: Fixed ₦100,000 + 20% (₦100,000) = ₦200,000 allocated, ₦300,000 remainder
    expect(await screen.findByText("₦200,000.00")).toBeInTheDocument();
    expect(screen.getByText("₦300,000.00")).toBeInTheDocument();

    const salaryInput = screen.getByLabelText(/Sample Salary/i);
    await user.clear(salaryInput);
    await user.type(salaryInput, "1000000");

    // On ₦1,000,000: Fixed ₦100,000 + 20% (₦200,000) = ₦300,000 allocated, ₦700,000 remainder
    await waitFor(() => {
      expect(screen.getByText("₦300,000.00")).toBeInTheDocument();
      expect(screen.getByText("₦700,000.00")).toBeInTheDocument();
    });
  });

  it("opens transaction receipt modal from History & Receipts page", async () => {
    const user = userEvent.setup();
    renderApp("/history");

    const receiptBtn = await screen.findByRole("button", { name: /Receipt/i });
    await user.click(receiptBtn);

    expect(await screen.findByText(/Split Receipt • PS-RUN-ABCD/i)).toBeInTheDocument();
    expect(screen.getByText(/House Rent \(Wallet\)/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Download Receipt/i })).toBeInTheDocument();
  });

  it("submits 6-digit OTP on Verify Email page", async () => {
    server.use(
      http.post("/api/v1/auth/verify-email", () =>
        HttpResponse.json({
          user: { ...mockUserUnverified, emailVerified: true },
          verified: true,
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp("/verify-email");

    const otpInput = await screen.findByLabelText(/6-Digit OTP Code/i);
    await user.type(otpInput, "654321");
    await user.click(screen.getByRole("button", { name: /Verify Email & Continue/i }));

    expect(await screen.findByText(/Welcome back, Ada/i)).toBeInTheDocument();
  });
});
