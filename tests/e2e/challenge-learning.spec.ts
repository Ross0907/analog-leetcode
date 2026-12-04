import { expect, test } from "@playwright/test";
import { challenges } from "../../lib/challenges";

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
  await page.goto("/problems/adc-acquisition-settling");
  await page.getByRole("button", { name: "Hide description", exact: true }).click();
  await expect(page.locator("#problem-description-pane")).toBeHidden();

  const workbench = page.getByRole("region", { name: "CircuitJS schematic and simulation workspace", exact: true });
  const toolbarAction = workbench.getByRole("button", { name: "Submit answer", exact: true });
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
