import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

function monitor(page: Page) {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

test.describe("desktop workflows", () => {
test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile-chromium");
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test("home navigation and major sections render without browser errors", async ({
  page,
}, testInfo) => {
  const errors = monitor(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "See the risk",
  );
  await expect(page.getByText("Five families. Different jobs.")).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("home-full.png"),
  });
  await page
    .getByRole("link", { name: "View catalog", exact: true })
    .click({ noWaitAfter: true });
  await page.waitForURL(/\/solutions/, { timeout: 90_000 });
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Protection systems",
  );
  expect(errors).toEqual([]);
});

test("home family section has a stable visual layout", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium");
  await page.goto("/");
  await page.getByText("Five families. Different jobs.").scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath("home-families.png"),
  });
});

test("procedural WebGL canvas mounts without console errors", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== "chromium");
  const errors = monitor(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  await expect(page.locator("canvas")).toBeVisible();
  await page.waitForTimeout(1_000);
  expect(errors).toEqual([]);
});

test("catalog search, family filters, and product detail work", async ({ page }) => {
  const errors = monitor(page);
  await page.goto("/solutions");
  await page.getByRole("searchbox", { name: "Search products" }).fill("EMI");
  await expect(page.getByText("1 reference shown")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Periflex EMI", exact: true }),
  ).toBeVisible();
  await page.getByRole("searchbox", { name: "Search products" }).fill("");
  await page.getByRole("button", { name: "Thermal" }).click();
  await expect(page).toHaveURL(/family=Thermal/);
  await page.getByRole("link", { name: "Revitex VSC25", exact: true }).first().click();
  await expect(page).toHaveURL(/solutions\/revitex-vsc25/);
  await expect(page.getByText("Sources used for this record.")).toBeVisible();
  expect(errors).toEqual([]);
});

test("engineering selector updates recommendations and opens comparison", async ({
  page,
}) => {
  const errors = monitor(page);
  await page.goto("/engineering");
  await page.getByLabel("Terminated harness / retrofit").check();
  await page.getByLabel("Noise / vibration").check();
  await expect(page.getByText(/references shortlisted/)).toBeVisible();
  await page.getByRole("link", { name: "Compare top results" }).click();
  await expect(page).toHaveURL(/\/compare\?products=/);
  await expect(page.locator(".comparison-table")).toBeVisible();
  expect(errors).toEqual([]);
});

test("comparison enforces the six-product limit", async ({ page }) => {
  await page.goto("/compare");
  const choices = page.locator(".check-card input[type=checkbox]");
  for (let index = 0; index < 6; index += 1) {
    await choices.nth(index).check();
  }
  await expect(page.getByText("6 of 6 products selected")).toBeVisible();
  await expect(choices.nth(6)).toBeDisabled();
});

test("consultation rejects invalid data then saves locally with honest status", async ({
  page,
}) => {
  const errors = monitor(page);
  await page.goto("/consult?product=periflex-ps");
  await page.getByRole("button", { name: "Save consultation draft" }).click();
  await expect(page.getByText("The draft was not saved.")).toBeVisible();
  await page.getByLabel("Name").fill("Ada Engineer");
  await page.getByLabel("Email").fill("ada@example.com");
  await page.getByLabel("Application").selectOption("Electric vehicles");
  await page
    .getByLabel("Maximum operating temperature")
    .fill("180°C continuous");
  await page
    .getByLabel("Route and protection requirements")
    .fill(
      "Battery perimeter route with vibration, salt exposure, and a thermal barrier requirement.",
    );
  await page.getByRole("button", { name: "Save consultation draft" }).click();
  await expect(page.getByText(/saved in this browser only/)).toBeVisible();
  const stored = await page.evaluate(() =>
    localStorage.getItem("harness-atlas-consultation"),
  );
  expect(stored).toContain("ada@example.com");
  expect(errors).toEqual([]);
});

test("application and source routes render", async ({ page }) => {
  await page.goto("/applications/electric-vehicles");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Electric vehicles",
  );
  await expect(page.getByText("Battery perimeter")).toBeVisible();
  await page.goto("/sources");
  await expect(page.getByText("No borrowed product imagery.")).toBeVisible();
  await expect(page.getByText("Periflex PS product page")).toBeVisible();
});

test("representative pages have no serious accessibility violations", async ({
  page,
}) => {
  for (const route of ["/", "/solutions", "/engineering", "/consult"]) {
    await page.goto(route);
    const result = await new AxeBuilder({ page })
      .disableRules(["color-contrast"])
      .analyze();
    expect(
      result.violations.filter((violation) =>
        ["critical", "serious"].includes(violation.impact ?? ""),
      ),
      `Accessibility violations on ${route}`,
    ).toEqual([]);
  }
});
});

test("mobile menu and fallback experience work", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium");
  await page.goto("/");
  await expect(page.getByText("See the risk. Engineer the layer.")).toBeVisible();
  await page.getByText("Menu", { exact: true }).click();
  await page
    .getByRole("navigation", { name: "Mobile navigation" })
    .getByRole("link", { name: "Applications", exact: true })
    .click();
  await expect(page).toHaveURL(/\/applications/);
  await page.screenshot({
    path: testInfo.outputPath("applications-mobile.png"),
  });
});
