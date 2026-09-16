import { expect, test, type Page } from "@playwright/test";

const QUESTION_COUNT = 25;

function nextButton(page: Page) {
  return page.getByRole("button", { name: /^(Next|See my reflection)/ });
}

/** The question h1 only renders after hydration, when handlers are live. */
async function awaitFlowReady(page: Page) {
  await expect(page.locator("h1")).toBeVisible();
  await page.waitForTimeout(150);
}

async function answerCurrent(page: Page) {
  await page.locator("button[aria-pressed]").first().click();
}

async function answerThrough(page: Page, upTo: number) {
  for (let i = 1; i <= upTo; i++) {
    await expect(
      page.getByText(`Question ${i} of ${QUESTION_COUNT}`, { exact: true }),
    ).toBeVisible();
    await answerCurrent(page);
    if (i < QUESTION_COUNT) await nextButton(page).click();
  }
}

test.describe("guest journey", () => {
  test("completes all 25 questions, sees results, bookmarks a prayer, survives reload", async ({
    page,
  }) => {
    await page.goto("/assessment/start");
    await awaitFlowReady(page);
    await answerThrough(page, QUESTION_COUNT);

    await expect(nextButton(page)).toHaveText(/See my reflection/);
    await nextButton(page).click();

    await page.waitForURL("**/assessment/results");
    await expect(
      page.getByRole("heading", { name: "Where you are right now" }),
    ).toBeVisible();
    await expect(page.getByText("Bible understanding")).toBeVisible();
    await expect(page.getByText("Where to focus next.")).toBeVisible();

    // Bookmark a prayer with no account.
    await page.goto("/prayers");
    const save = page
      .getByRole("button", { name: /^Save$/ })
      .first();
    await save.click();
    await expect(
      page.getByRole("button", { name: /^Saved$/ }).first(),
    ).toBeVisible();

    // Everything survives a reload.
    await page.waitForTimeout(500);
    await page.reload();
    await expect(
      page.getByRole("button", { name: /^Saved$/ }).first(),
    ).toBeVisible();

    await page.goto("/journey");
    await expect(
      page.getByRole("heading", { name: "Welcome back." }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Where you are right now" }),
    ).toBeVisible();
    // The bookmarked prayer shows under saved prayers.
    await expect(page.getByText("Your saved prayers.")).toBeVisible();
    await expect(
      page.locator("article").filter({ hasText: "A prayer for" }).first(),
    ).toBeVisible();
  });

  test("refresh at Q14 resumes at Q14 with answers intact", async ({
    page,
  }) => {
    await page.goto("/assessment/start");
    await awaitFlowReady(page);
    await answerThrough(page, 13);
    await expect(
      page.getByText(`Question 14 of ${QUESTION_COUNT}`, { exact: true }),
    ).toBeVisible();

    await page.waitForTimeout(500);
    await page.reload();
    await expect(
      page.getByText(`Question 14 of ${QUESTION_COUNT}`, { exact: true }),
    ).toBeVisible();

    // Going back shows the previously selected answer still pressed.
    await page.getByRole("button", { name: "Back" }).click();
    await expect(
      page.locator('button[aria-pressed="true"]').first(),
    ).toBeVisible();
  });

  test("offline: answering keeps working and persists locally", async ({
    page,
    context,
  }) => {
    await page.goto("/assessment/start");
    await awaitFlowReady(page);
    await expect(
      page.getByText(`Question 1 of ${QUESTION_COUNT}`, { exact: true }),
    ).toBeVisible();

    await context.setOffline(true);
    await answerThrough(page, 3);
    await expect(
      page.getByText(`Question 4 of ${QUESTION_COUNT}`, { exact: true }),
    ).toBeVisible();
    await page.waitForTimeout(500);

    await context.setOffline(false);
    await page.reload();
    await expect(
      page.getByText(`Question 4 of ${QUESTION_COUNT}`, { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Back" }).click();
    await expect(
      page.locator('button[aria-pressed="true"]').first(),
    ).toBeVisible();
  });

  test("keyboard: number keys select and Enter advances", async ({ page }) => {
    await page.goto("/assessment/start");
    await awaitFlowReady(page);
    await expect(
      page.getByText(`Question 1 of ${QUESTION_COUNT}`, { exact: true }),
    ).toBeVisible();
    await page.keyboard.press("2");
    await expect(
      page.locator('button[aria-pressed="true"]').first(),
    ).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(
      page.getByText(`Question 2 of ${QUESTION_COUNT}`, { exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Alt+ArrowLeft");
    await expect(
      page.getByText(`Question 1 of ${QUESTION_COUNT}`, { exact: true }),
    ).toBeVisible();
  });

  test("prayer text is server-rendered for SEO", async ({ page }) => {
    const response = await page.request.get("/prayers/a-prayer-for-anxious-nights");
    const html = await response.text();
    expect(html).toContain("the house is quiet but my mind is not");
    expect(html).toContain("Philippians 4:6");
  });
});
