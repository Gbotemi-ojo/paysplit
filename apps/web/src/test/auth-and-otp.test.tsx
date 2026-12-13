import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import {
  defaultHandlers,
  mockUnverifiedEmailUser,
  mockVerifiedEmailUser,
  renderApp,
} from "./testUtils";

const server = setupServer(...defaultHandlers);

beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe("Authentication, Nigerian Phone Validation & Mandatory OTP Flow", () => {
  it("redirects unauthenticated users to Login and navigates to Forgot Password", async () => {
    server.use(
      http.get("/api/v1/auth/me", () => HttpResponse.json({}, { status: 401 })),
      http.post("/api/v1/auth/refresh", () => HttpResponse.json({}, { status: 401 })),
    );

    const user = userEvent.setup();
    renderApp("/");
    expect(await screen.findByText(/Sign in to PaySplit/i)).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: /Forgot password\?/i }));
    expect(await screen.findByText(/Reset your password/i)).toBeInTheDocument();
  });

  it("enforces required Nigerian +234 phone number on Signup and rejects invalid numbers", async () => {
    server.use(
      http.get("/api/v1/auth/me", () => HttpResponse.json({}, { status: 401 })),
      http.post("/api/v1/auth/refresh", () => HttpResponse.json({}, { status: 401 })),
    );

    const user = userEvent.setup();
    renderApp("/signup");

    // Must NOT say Optional
    expect(screen.queryByText(/Optional/i)).not.toBeInTheDocument();
    expect(screen.getByText("+234")).toBeInTheDocument();

    await user.type(screen.getByLabelText(/First Name/i), "Tunde");
    await user.type(screen.getByLabelText(/Last Name/i), "Balogun");
    await user.type(screen.getByLabelText(/Email/i), "tunde@paysplit.ng");
    // Enter an invalid non-Nigerian number (e.g. 1234567890)
    await user.type(screen.getByLabelText(/Nigerian Phone Number/i), "1234567890");
    await user.type(screen.getByLabelText(/^Password$/i), "SecurePass123");
    await user.type(screen.getByLabelText(/Confirm Password/i), "SecurePass123");
    await user.click(screen.getByRole("button", { name: /Create account/i }));

    expect(await screen.findByText(/valid 11-digit Nigerian phone number/i)).toBeInTheDocument();
  });

  it("normalizes 11-digit Nigerian phone input (08012345678) to +2348012345678 on signup and redirects to mandatory OTP", async () => {
    const submittedBodies: Array<Record<string, unknown>> = [];
    server.use(
      http.get("/api/v1/auth/me", () => HttpResponse.json({ user: mockUnverifiedEmailUser })),
      http.post("/api/v1/auth/signup", async ({ request }) => {
        submittedBodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(
          { user: mockUnverifiedEmailUser, otpSent: true },
          { status: 201 },
        );
      }),
    );

    const user = userEvent.setup();
    renderApp("/signup");

    await user.type(screen.getByLabelText(/First Name/i), "Ada");
    await user.type(screen.getByLabelText(/Last Name/i), "Okafor");
    await user.type(screen.getByLabelText(/Email/i), "ada@paysplit.ng");
    await user.type(screen.getByLabelText(/Nigerian Phone Number/i), "08012345678");
    await user.type(screen.getByLabelText(/^Password$/i), "SecurePass123");
    await user.type(screen.getByLabelText(/Confirm Password/i), "SecurePass123");
    await user.click(screen.getByRole("button", { name: /Create account/i }));

    expect(await screen.findByText(/Verify your email/i)).toBeInTheDocument();
    expect(submittedBodies[0]?.phone).toBe("+2348012345678");
    // OTP MUST NOT be skippable
    expect(screen.queryByText(/Skip for now/i)).not.toBeInTheDocument();
  });

  it("blocks unverified-email users from accessing Dashboard or Split Rules and unlocks after valid 6-digit OTP", async () => {
    let verified = false;
    server.use(
      http.get("/api/v1/auth/me", () =>
        HttpResponse.json({
          user: verified ? mockVerifiedEmailUser : mockUnverifiedEmailUser,
        }),
      ),
      http.post("/api/v1/auth/verify-email", async ({ request }) => {
        const body = (await request.json()) as { otp: string };
        if (body.otp !== "654321") {
          return HttpResponse.json(
            { error: { code: "INVALID_OTP", message: "Incorrect 6-digit verification code" } },
            { status: 400 },
          );
        }
        verified = true;
        return HttpResponse.json({ user: mockVerifiedEmailUser, verified: true });
      }),
    );

    const user = userEvent.setup();
    // Attempt to bypass OTP by navigating straight to /rules
    renderApp("/rules");

    // Must be forcibly redirected to /verify-email
    expect(await screen.findByText(/Verify your email/i)).toBeInTheDocument();
    expect(screen.queryByText(/Skip for now/i)).not.toBeInTheDocument();

    // Wrong OTP displays error
    const otpInput = screen.getByLabelText(/6-Digit OTP Code/i);
    await user.type(otpInput, "000000");
    await user.click(screen.getByRole("button", { name: /Verify Email & Continue/i }));
    expect(await screen.findByText(/Incorrect 6-digit verification code/i)).toBeInTheDocument();

    // Correct 6-digit OTP unlocks Dashboard
    await user.clear(otpInput);
    await user.type(otpInput, "654321");
    await user.click(screen.getByRole("button", { name: /Verify Email & Continue/i }));

    await waitFor(() => {
      expect(screen.getByText(/Welcome back, Ada/i)).toBeInTheDocument();
    });
  });
});
