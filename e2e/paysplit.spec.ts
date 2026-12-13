import { expect, test } from "@playwright/test";

test.describe("PaySplit Full User Lifecycle E2E", () => {
  test("signup -> KYC gate -> Dojah sandbox KYC -> pay-in simulator -> split rules -> execute split -> download receipt", async ({
    page,
  }) => {
    const uniqueEmail = `e2e-${Date.now()}@paysplit.ng`;

    // 1. Signup
    await page.goto("/signup");
    await page.getByLabel(/First Name/i).fill("Tunde");
    await page.getByLabel(/Last Name/i).fill("Balogun");
    await page.getByLabel(/Email/i).fill(uniqueEmail);
    await page.getByLabel(/Phone Number/i).fill("08012345678");
    await page.getByLabel(/^Password$/i).fill("SecurePass123");
    await page.getByLabel(/Confirm Password/i).fill("SecurePass123");
    await page.getByRole("button", { name: /Create account/i }).click();

    // 1b. Complete 6-digit Email OTP verification
    await expect(page.getByText(/Verify your email/i)).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: /Use Code/i }).click();
    await page.getByRole("button", { name: /Verify Email & Continue/i }).click();

    // 2. Dashboard loads with KYC Gate banner active
    await expect(page.getByText(/Welcome back, Tunde/i)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Disbursements Locked/i)).toBeVisible();

    // 3. Configure Savings Wallet & Beneficiary even before KYC
    await page.getByRole("link", { name: /Wallets & Beneficiaries/i }).click();
    await page.getByLabel(/Goal Name/i).fill("House Rent");
    await page.getByLabel(/Target Amount/i).fill("1200000");
    await page.getByRole("button", { name: /Create Savings Wallet/i }).click();
    await expect(page.getByText(/House Rent/i).first()).toBeVisible();

    await page.getByLabel(/Nickname/i).fill("Landlord");
    await page.getByLabel(/Account Number/i).fill("0123456789");
    await page.getByRole("button", { name: /Save Beneficiary/i }).click();
    await expect(page.getByText(/Landlord/i).first()).toBeVisible();

    // 4. Build Split Rules & verify Live Preview Calculator
    await page.getByRole("link", { name: /Split Rules/i }).click();
    await page.getByLabel(/Rule Name/i).fill("Rent Savings 20%");
    await page.getByRole("button", { name: /Add Split Rule/i }).click();
    await expect(page.getByText(/Rent Savings 20%/i).first()).toBeVisible();
    await expect(page.getByText("₦100,000.00").first()).toBeVisible();

    // 5. Simulate Salary Pay-In before KYC
    await page.getByRole("link", { name: /Overview/i }).click();
    await page.getByRole("button", { name: /Simulate Salary Pay-In/i }).first().click();
    await page.getByRole("button", { name: /Credit Salary/i }).click();
    await expect(page.getByText("₦500,000.00").first()).toBeVisible();

    // Attempting to execute split before KYC must show KYC rejection error
    await page.getByRole("button", { name: /Run Split Now/i }).click();
    await expect(page.getByText(/KYC verification is required/i)).toBeVisible();

    // 6. Complete Dojah Sandbox KYC Verification
    await page.getByRole("link", { name: /KYC Verification/i }).click();
    await page.getByRole("button", { name: /Fill Dojah Sandbox Test Data/i }).click();
    await page.getByRole("button", { name: /Submit KYC Verification/i }).click();
    await expect(page.getByText(/Status: VERIFIED/i)).toBeVisible({ timeout: 20_000 });

    // 7. Execute Split Now after KYC Verified
    await page.getByRole("link", { name: /Overview/i }).click();
    await expect(page.getByText(/Disbursements Locked/i)).not.toBeVisible();
    await page.getByRole("button", { name: /Run Split Now/i }).click();
    await expect(page.getByText(/Salary split executed successfully/i)).toBeVisible({
      timeout: 15_000,
    });

    // 8. Inspect History & Open Downloadable Receipt
    await page.getByRole("link", { name: /History & Receipts/i }).click();
    await page.getByRole("button", { name: /Receipt/i }).first().click();
    await expect(page.getByText(/Split Receipt • PS-/i)).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: /Download Receipt/i }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^paysplit-receipt-.*\.html$/);
  });
});
