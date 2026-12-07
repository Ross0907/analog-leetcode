import { expect, test } from "@playwright/test";
import { challenges } from "../../lib/challenges";

test("phone catalog shows the first problem with direct filters and navigation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let releaseScripts = () => {};
  const scriptsReady = new Promise<void>(resolve => { releaseScripts = resolve; });
  await page.route("**/*", async route => {
    if (route.request().resourceType() === "script") await scriptsReady;
    await route.continue();
  });
  const rows = page.getByRole("table", { name: "Analog electronics problems" }).getByRole("row");
  const filters = page.getByRole("complementary", { name: "Problem filters" });
  const search = page.getByRole("textbox", { name: "Search problems" });
  const solved = filters.getByRole("radio", { name: "Solved", exact: true });
  const clear = filters.getByRole("button", { name: "Clear filters" });
  try {
    await page.goto("/problems", { waitUntil: "commit" });
    await expect(rows.first().locator("strong")).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("navigation", { name: "Practice tracks" }).getByRole("link")).toHaveCount(2);
    for (const name of ["Difficulty", "Domain", "Progress"]) {
      const group = filters.getByRole("group", { name, exact: true });
      await expect(group).toBeVisible();
      await expect(group.getByRole("radio").first()).toBeDisabled();
    }
    await expect(search).toBeDisabled();
    await expect(solved).toBeDisabled();
    await expect(clear).toBeDisabled();
    await expect(page.getByRole("button", { name: "Random problem" })).toBeDisabled();
  } finally {
    releaseScripts();
  }
  await solved.check();
  await expect(page.getByRole("heading", { name: "No matching problems" })).toBeVisible();
  await clear.click();
  await expect(rows).toHaveCount(challenges.length);
  await search.fill("Precision voltage divider");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Precision voltage divider");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
  test(`workbench actions are directly reachable at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/problems/precision-voltage-divider");
    const actions = page.getByRole("group", { name: "Run and submit", exact: true });
    const views = page.getByRole("group", { name: "Workbench views", exact: true });
    const files = page.getByRole("group", { name: "Circuit files", exact: true });
    const run = actions.getByRole("button", { name: /^(Run|Pause)$/ });
    const submit = actions.getByRole("button", { name: "Submit circuit", exact: true });
    const layout = views.getByRole("combobox", { name: "Workspace layout" });
    const controls = [
      submit,
      run,
      ...["Schematic", "Instruments", "SPICE settings"].map(name => views.getByRole("button", { name, exact: true })),
      layout,
      ...["Save", "Export", "Share circuit", "Open", "Restore starter"].map(name => files.getByRole("button", { name, exact: true })),
    ];
    for (const control of controls) {
      await expect(control).toBeEnabled();
      await expect(control).toBeInViewport({ ratio: 1 });
      await control.click({ trial: true });
    }
    await submit.focus();
    for (const control of controls.slice(1)) {
      await page.keyboard.press("Tab");
      await expect(control).toBeFocused();
    }
    await expect(views.getByRole("combobox")).toHaveCount(1);
    await expect(actions.getByRole("combobox")).toHaveCount(0);
    await expect(files.getByRole("combobox")).toHaveCount(0);
  });
}

test("problem panel modes persist and a worked answer updates searchable progress", async ({ page }) => {
  await page.goto("/problems/loaded-divider");
  await expect(page.locator('p[role="status"]')).toContainText(/Editor ready|Captured/, { timeout: 40_000 });
  await page.getByRole("button", { name: "Compact description", exact: true }).click();
  await expect(page.locator(".challenge-workspace")).toHaveAttribute("data-problem-mode", "compact");
  await page.getByRole("button", { name: "Hide description", exact: true }).click();
  await expect(page.locator("#problem-description-pane")).toBeHidden();
  await page.reload();
  await expect(page.getByRole("button", { name: "Hide description", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#problem-description-pane")).toBeHidden();
  await page.getByRole("button", { name: "Expand description", exact: true }).click();
  await page.getByRole("button", { name: "Submit answer", exact: true }).click();
  const form = page.getByRole("region", { name: "Submit your answer", exact: true });
  const answer = form.getByRole("textbox", { name: "Loaded output (V)", exact: true });
  const submit = form.getByRole("button", { name: "Submit answer", exact: true });
  const verdict = form.getByRole("status");
  await answer.fill("2.5 A");
  await submit.click();
  await expect(verdict).toContainText("Check your input.");
  await expect(answer).toHaveAttribute("aria-invalid", "true");
  await answer.fill("2.5 V");
  await expect(verdict).toBeEmpty();
  await submit.click();
  await expect(verdict).toContainText("outside the accepted tolerance");
  await answer.fill("1.6667 V");
  await expect(verdict).toBeEmpty();
  await submit.click();
  await expect(verdict).toContainText("Correct.");
  await expect(verdict).toContainText("Progress saved in this browser.");
  await form.getByText("Worked solution", { exact: true }).click();
  await expect(form.locator("details")).toContainText("5 kΩ");
  await page.goto("/problems");
  await expect(page.getByText(`1 / ${challenges.length} completed`, { exact: true })).toBeVisible();
  await page.getByRole("radio", { name: "Solved", exact: true }).check();
  await expect(page.locator(".catalog-row")).toHaveCount(1);
  await expect(page.locator(".catalog-row")).toContainText("A voltmeter that loads the divider");
  await expect(page.locator(".catalog-row")).toContainText("Answer check");
  await page.getByRole("button", { name: "Random problem", exact: true }).click();
  await expect(page).toHaveURL(/\/problems\/loaded-divider$/);
});

test("ADC settling answers can be submitted from the workbench with the description hidden", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/problems/adc-acquisition-settling");
  const workbench = page.getByRole("region", { name: "CircuitJS schematic and simulation workspace", exact: true });
  const toolbarAction = workbench.getByRole("button", { name: "Submit answer", exact: true });
  await expect(toolbarAction).toBeInViewport();
  await page.getByRole("button", { name: "Hide description", exact: true }).click();
  await expect(page.locator("#problem-description-pane")).toBeHidden();

  await expect(toolbarAction).toBeInViewport();
  await toolbarAction.click();

  const form = workbench.getByRole("region", { name: "Submit your answer", exact: true });
  const answer = form.getByRole("textbox", { name: "Remaining settling error at 1 µs (V)", exact: true });
  const submit = form.getByRole("button", { name: "Submit answer", exact: true });
  const verdict = form.getByRole("status");
  await expect(answer).toBeFocused();
  await answer.fill("100 µV");
  await submit.click();
  await expect(verdict).toContainText("outside the accepted tolerance");
  await answer.fill("149.82 µV");
  const grade = page.waitForResponse(response => new URL(response.url()).pathname === "/api/grade" && response.request().method() === "POST");
  await submit.click();
  expect(await (await grade).json()).toMatchObject({ passed: true, authenticated: false, persisted: false });
  await expect(verdict).toContainText("Correct.");
  await expect(verdict).toContainText("Progress saved in this browser.");
  await expect(page.locator("#problem-description-pane")).toBeHidden();

  await page.goto("/problems");
  await expect(page.getByText(`1 / ${challenges.length} completed`, { exact: true })).toBeVisible();
  await page.getByRole("radio", { name: "Solved", exact: true }).check();
  await expect(page.locator(".catalog-row")).toHaveCount(1);
  await expect(page.locator(".catalog-row")).toContainText("Give the ADC time to acquire");
});

test("collapsed description leaves a usable schematic viewport on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 900 });
  await page.goto("/problems/noninverting-feedback");
  await expect(page.locator('p[role="status"]')).toContainText(/Editor ready|Captured/, { timeout: 40_000 });
  await page.getByRole("button", { name: "Hide description", exact: true }).click();
  await expect(page.locator("#problem-description-pane")).toBeHidden();
  const frame = page.getByTitle("CircuitJS schematic editor", { exact: true });
  await expect(frame).toBeVisible();
  const bounds = await frame.boundingBox();
  expect(bounds!.width).toBeGreaterThan(400);
  expect(bounds!.height).toBeGreaterThan(350);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(601);
});
