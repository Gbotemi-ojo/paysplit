import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { defaultHandlers, mockKycVerifiedUser, renderApp } from "./testUtils";

const server = setupServer(...defaultHandlers);

beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe("Dashboard & Dojah KYC Verification Pages", () => {
  it("renders Dashboard KPI balances, virtual account card, and simulates salary pay-in", async () => {
    let simulatedKobo = 0;
    server.use(
      http.post("/api/v1/payments/sandbox/simulate-payin", async ({ request }) => {
        const body = (await request.json()) as { amountKobo: number };
        simulatedKobo = body.amountKobo;
        return HttpResponse.json({ balanceAfterKobo: 100_000_000 }, { status: 201 });
      }),
    );

    const user = userEvent.setup();
    renderApp("/");

    expect(await screen.findByText("1136907034", {}, { timeout: 4000 })).toBeInTheDocument();
    expect((await screen.findAllByText("₦500,000.00", {}, { timeout: 4000 })).length).toBeGreaterThan(0);

    await user.click(screen.getAllByRole("button", { name: /Simulate Salary Pay-In/i })[0]!);
    expect(await screen.findByText(/Simulate Salary Pay-In \(Sandbox\)/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Credit Salary/i }));

    expect(await screen.findByText(/Simulated salary pay-in of ₦500,000.00 credited/i)).toBeInTheDocument();
    expect(simulatedKobo).toBe(50_000_000);
  });

  it("shows clear KYC gate error when Run Split Now is clicked before KYC verification", async () => {
    server.use(
      http.post("/api/v1/split-runs/execute", () =>
        HttpResponse.json(
          {
            error: {
              code: "KYC_NOT_VERIFIED",
              message: "KYC verification is required before executing splits or disbursing funds.",
            },
          },
          { status: 403 },
        ),
      ),
    );

    const user = userEvent.setup();
    renderApp("/");
    expect(await screen.findByText(/Welcome back, Ada/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Run Split Now/i }));
    expect(await screen.findByText(/KYC verification is required/i)).toBeInTheDocument();
  });

  it("fills Dojah Sandbox Test Data on KYC page and submits NIN lookup cleanly", async () => {
    let submittedNin = "";
    server.use(
      http.post("/api/v1/kyc/verify-nin", async ({ request }) => {
        const body = (await request.json()) as { nin: string };
        submittedNin = body.nin;
        return HttpResponse.json({
          verification: {
            id: "v-1",
            status: "VERIFIED",
            ninMasked: "701*****789",
            verifiedName: "John Doe Musa",
          },
        });
      }),
      http.get("/api/v1/auth/me", () => HttpResponse.json({ user: mockKycVerifiedUser })),
    );

    const user = userEvent.setup();
    renderApp("/kyc");

    await user.click(await screen.findByRole("button", { name: /Fill Dojah Sandbox Test Data/i }));
    await user.click(screen.getByRole("button", { name: /Submit KYC Verification/i }));

    expect(await screen.findByText(/Dojah KYC verification completed/i)).toBeInTheDocument();
    expect(submittedNin).toBe("70123456789");
  });
});
