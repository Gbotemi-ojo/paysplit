import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { defaultHandlers, mockKycVerifiedUser, renderApp } from "./testUtils";

const server = setupServer(...defaultHandlers);

beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe("AppShell Navigation, Sticky Sign Out, Mobile Drawer & Notifications", () => {
  it("renders a sticky full-viewport desktop sidebar so Sign out stays pinned without scrolling", async () => {
    const { container } = renderApp("/");
    expect(await screen.findByText(/Welcome back, Ada/i)).toBeInTheDocument();

    const sidebar = container.querySelector("aside");
    expect(sidebar).not.toBeNull();
    expect(sidebar?.className).toContain("sticky");
    expect(sidebar?.className).toContain("top-0");
    expect(sidebar?.className).toContain("h-screen");
    expect(screen.getByRole("button", { name: /Sign out/i })).toBeInTheDocument();
  });

  it("opens mobile hamburger menu and closes it when clicking outside backdrop or pressing Escape", async () => {
    const user = userEvent.setup();
    renderApp("/");
    expect(await screen.findByText(/Welcome back, Ada/i)).toBeInTheDocument();

    const toggleBtn = screen.getByRole("button", { name: /Toggle navigation menu/i });
    await user.click(toggleBtn);

    expect(screen.getByRole("navigation", { name: /Mobile navigation/i })).toBeInTheDocument();

    // Clicking outside on backdrop closes the drawer
    await user.click(screen.getByTestId("mobile-menu-backdrop"));
    expect(screen.queryByRole("navigation", { name: /Mobile navigation/i })).not.toBeInTheDocument();

    // Re-open and press Escape to close
    await user.click(toggleBtn);
    expect(screen.getByRole("navigation", { name: /Mobile navigation/i })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("navigation", { name: /Mobile navigation/i })).not.toBeInTheDocument();
  });

  it("opens notifications popover, marks all read, and closes when clicking outside", async () => {
    let markAllCalled = false;
    server.use(
      http.post("/api/v1/notifications/read-all", () => {
        markAllCalled = true;
        return HttpResponse.json({ updated: true });
      }),
    );

    const user = userEvent.setup();
    renderApp("/");
    expect(await screen.findByText(/Welcome back, Ada/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Notifications/i }));
    expect(await screen.findByText(/Salary Pay-In Received/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Mark all read/i }));
    await waitFor(() => expect(markAllCalled).toBe(true));

    // Clicking outside closes the notifications popover
    await user.click(screen.getByText(/Welcome back, Ada/i));
    expect(screen.queryByText(/Salary Pay-In Received/i)).not.toBeInTheDocument();
  });

  it("shows KYC Disbursements Locked banner for UNVERIFIED users and hides it for VERIFIED users", async () => {
    renderApp("/");
    expect(await screen.findByText(/Disbursements Locked/i)).toBeInTheDocument();
  });

  it("hides KYC Disbursements Locked banner when user KYC is VERIFIED", async () => {
    server.use(http.get("/api/v1/auth/me", () => HttpResponse.json({ user: mockKycVerifiedUser })));
    renderApp("/");
    expect(await screen.findByText(/Welcome back, Ada/i)).toBeInTheDocument();
    expect(screen.queryByText(/Disbursements Locked/i)).not.toBeInTheDocument();
  });
});
