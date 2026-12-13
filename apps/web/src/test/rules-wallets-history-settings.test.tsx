import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { defaultHandlers, renderApp } from "./testUtils";

const server = setupServer(...defaultHandlers);

beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe("Split Rules, Wallets, Beneficiaries, History & Settings Pages", () => {
  it("computes live kobo split breakdown dynamically and allows exact whole-Naira fixed rule step", async () => {
    const user = userEvent.setup();
    renderApp("/rules");

    expect(await screen.findByText("₦200,000.00", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText("₦300,000.00")).toBeInTheDocument();

    // Switch to FIXED allocation and verify step="0.01" allows whole Naira like 50000
    await user.selectOptions(screen.getByLabelText(/Allocation Type/i), "FIXED");
    const valueInput = screen.getByLabelText(/Fixed Amount \(₦\)/i) as HTMLInputElement;
    expect(valueInput.step).toBe("0.01");

    const salaryInput = screen.getByLabelText(/Sample Salary/i);
    await user.clear(salaryInput);
    await user.type(salaryInput, "1000000");

    await waitFor(() => {
      expect(screen.getByText("₦300,000.00")).toBeInTheDocument();
      expect(screen.getByText("₦700,000.00")).toBeInTheDocument();
    });
  });

  it("filters Nigerian banks on Wallets & Beneficiaries page and opens Savings Wallet withdrawal modal", async () => {
    let withdrawnAmountKobo = 0;
    server.use(
      http.post("/api/v1/wallets/:id/withdraw", async ({ request }) => {
        const body = (await request.json()) as { amountKobo: number };
        withdrawnAmountKobo = body.amountKobo;
        return HttpResponse.json({
          withdrawnKobo: body.amountKobo,
          savingsBalanceAfterKobo: 5_000_000,
          collectionBalanceAfterKobo: 55_000_000,
        });
      }),
    );

    const user = userEvent.setup();
    renderApp("/wallets");

    // Bank search filters dropdown options cleanly
    const searchInput = await screen.findByPlaceholderText(/Filter 374 banks/i);
    await user.type(searchInput, "Kuda");
    expect(screen.getByRole("option", { name: /Kuda Microfinance Bank/i })).toBeInTheDocument();

    // Open Move to Collection withdrawal modal
    await user.click(screen.getByRole("button", { name: /Move to Collection/i }));
    const amountField = await screen.findByLabelText(/Amount to Move/i);
    await user.clear(amountField);
    await user.type(amountField, "50000");
    await user.click(screen.getByRole("button", { name: /Confirm Transfer/i }));

    expect(await screen.findByText(/Moved funds from House Rent/i)).toBeInTheDocument();
    expect(withdrawnAmountKobo).toBe(5_000_000);
  });

  it("opens transaction receipt modal and switches to Double-Entry Ledger tab on History page", async () => {
    const user = userEvent.setup();
    renderApp("/history");

    const receiptBtn = await screen.findByRole("button", { name: /Receipt/i });
    await user.click(receiptBtn);

    expect(await screen.findByText(/Split Receipt • PS-RUN-ABCD/i)).toBeInTheDocument();
    expect(screen.getByText(/House Rent \(Wallet\)/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Download Receipt/i })).toBeInTheDocument();

    // Close modal and switch to Double-Entry Ledger tab
    await user.click(screen.getByRole("button", { name: "✕" }));
    await user.click(screen.getByRole("button", { name: /Double-Entry Ledger/i }));
    expect(await screen.findByText(/Salary pay-in from Employer Ltd/i)).toBeInTheDocument();
  });

  it("renders +234 phone input on Settings page, saves profile, and blocks mismatched passwords", async () => {
    let patchedPhone = "";
    server.use(
      http.patch("/api/v1/auth/profile", async ({ request }) => {
        const body = (await request.json()) as { phone?: string };
        patchedPhone = body.phone ?? "";
        return HttpResponse.json({ user: {} });
      }),
    );

    const user = userEvent.setup();
    renderApp("/settings");

    expect(await screen.findByText(/Account Settings/i)).toBeInTheDocument();
    const phoneInput = screen.getByLabelText(/Nigerian Phone Number/i);
    await user.clear(phoneInput);
    await user.type(phoneInput, "08099887766");
    await user.click(screen.getByRole("button", { name: /Save Profile/i }));

    expect(await screen.findByText(/Profile details updated/i)).toBeInTheDocument();
    expect(patchedPhone).toBe("+2348099887766");

    // Password mismatch check
    await user.type(screen.getByLabelText(/Current Password/i), "SecurePass123");
    await user.type(screen.getByLabelText(/^New Password$/i), "NewPass456");
    await user.type(screen.getByLabelText(/Confirm New Password/i), "Different789");
    await user.click(screen.getByRole("button", { name: /Update Password/i }));

    expect(await screen.findByText(/New passwords do not match/i)).toBeInTheDocument();
  });
});
