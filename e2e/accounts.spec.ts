import { expect, test } from "@playwright/test";

const supabaseConfigured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);

test.describe("security headers", () => {
  test("every page carries CSP, HSTS, nosniff and frame-ancestors none", async ({ page }) => {
    const res = await page.request.get("/");
    const csp = res.headers()["content-security-policy"] ?? "";
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("fonts.gstatic.com");
    expect(csp).toContain("challenges.cloudflare.com");
    expect(res.headers()["strict-transport-security"]).toContain("max-age=");
    expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  });
});

test.describe("sign-in", () => {
  test("offers a magic link and Google, and says nothing is lost by not signing in", async ({
    page,
  }) => {
    await page.goto("/sign-in");
    await expect(page.getByRole("heading", { name: "Save your journey." })).toBeVisible();
    await expect(page.getByText(/Nothing is lost by not signing in/)).toBeVisible();
    if (supabaseConfigured) {
      await expect(page.getByLabel("Email me a sign-in link")).toBeVisible();
      await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
    }
  });

  test("the account page is honest with guests", async ({ page }) => {
    await page.goto("/account");
    await expect(page.getByText(/You.re not signed in\./)).toBeVisible();
  });
});

test.describe("sync nudge", () => {
  test.skip(!supabaseConfigured, "needs NEXT_PUBLIC_SUPABASE_URL at build time");

  test("appears after a first save, is dismissible, and stays dismissed", async ({ page }) => {
    await page.goto("/journey");
    await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
    await expect(page.getByText("Want this on your other devices?")).toHaveCount(0);

    await page.goto("/prayers");
    await page.getByRole("button", { name: /^Save$/ }).first().click();
    await expect(page.getByRole("button", { name: /^Saved$/ }).first()).toBeVisible();
    await page.waitForTimeout(300);

    await page.goto("/journey");
    await expect(page.getByText("Want this on your other devices?")).toBeVisible();
    await page.getByRole("button", { name: "Not now" }).click();
    await expect(page.getByText("Want this on your other devices?")).toHaveCount(0);

    // Let the IndexedDB write land before navigating away.
    await page.waitForTimeout(500);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
    await expect(page.getByText("Your saved prayers.")).toBeVisible();
    await expect(page.getByText("Want this on your other devices?")).toHaveCount(0);
  });
});

test.describe("POST /api/prayer", () => {
  test("rejects requests without a Turnstile token and malformed bodies", async ({ page }) => {
    const missing = await page.request.post("/api/prayer", {
      data: { text: "hello" },
    });
    expect(missing.status()).toBe(400);
    const malformed = await page.request.post("/api/prayer", {
      data: "{not json",
      headers: { "content-type": "application/json" },
    });
    expect(malformed.status()).toBe(400);
    const tooLong = await page.request.post("/api/prayer", {
      data: { text: "x".repeat(1001), turnstileToken: "t" },
    });
    expect(tooLong.status()).toBe(400);
  });
});
