import { expect, test } from "@playwright/test";
import type { CircuitJsApi } from "../../lib/circuitjs";

test("parts-only practice cannot simulate or submit an unwired reference solution", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const slug of ["wire-adc-reference", "wire-antialias-filter"]) {
    await page.goto(`/problems/${slug}`);
    const workspace = page.getByRole("region", { name: "CircuitJS schematic and simulation workspace", exact: true });
    await expect(workspace.locator('p[role="status"]')).toContainText(/Editor ready|Captured/, { timeout: 45_000 });
    await expect(workspace.getByText("Connect the supplied parts to build the starter circuit.")).toBeVisible();
    await expect(workspace.getByText(/ground symbols|source −/).first()).toBeVisible();
    await workspace.getByRole("button", { name: "SPICE settings", exact: true }).click();
    await expect(workspace.getByRole("button", { name: "Instruments", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("combobox", { name: "SPICE analysis source", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "Run simulation", exact: true }).click();
    await expect(workspace.getByRole("alert")).toContainText(/wire|not connected|output junction/i);
    await expect(page.locator(".result-footer")).toHaveCount(0);
    await page.getByRole("button", { name: "Submit circuit", exact: true }).click();
    await expect(page.locator(".grade-card.submission-issue")).toContainText(/wire|not connected|output junction/i);
    await expect(page.locator(".grade-score")).toHaveCount(0);
    await expect(page.locator(".grade-card.passed")).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test("converter lesson connects its block explanation to named comparator probes", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/problems/flash-adc-thermometer");
  const workspace = page.getByRole("region", { name: "CircuitJS schematic and simulation workspace", exact: true });
  await expect(workspace.locator('p[role="status"]')).toContainText(/Editor ready|Captured/, { timeout: 45_000 });
  const blocks = page.getByRole("figure", { name: "Parallel conversion" });
  await expect(blocks).toBeVisible();
  await expect(blocks.getByText("Encoder", { exact: true })).toBeVisible();
  await expect(blocks.getByRole("list", { name: "Signal connections" }).getByRole("listitem")).toHaveCount(3);
  await workspace.getByRole("button", { name: "Instruments", exact: true }).click();
  await workspace.locator("details > summary").filter({ hasText: "Probes & capture settings" }).click();
  for (const label of ["V(vin)", "V(t1)", "V(t2)", "V(t3)"]) await expect(workspace.getByRole("checkbox", { name: `Enable ${label}`, exact: true })).toBeChecked();
  await page.setViewportSize({ width: 600, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(601);
  await blocks.screenshot({ path: ".tmp/converter-blocks.png" });
  expect(errors).toEqual([]);
});

test("the sample-and-hold switch uses its control voltage to open and close", async ({ page }) => {
  await page.goto('/problems/sample-hold-droop');
  const workspace = page.getByRole('region', { name: 'CircuitJS schematic and simulation workspace', exact: true });
  // The starter capture temporarily owns the timestep and solver callbacks.
  await expect(workspace.locator('p[role="status"]')).toContainText('Captured', { timeout: 45000 });
  await expect(workspace.getByRole('button', { name: 'Add analog switch', exact: true })).toBeEnabled({ timeout: 45000 });
  await workspace.getByText('Analog switch controls', { exact: true }).click();
  await expect(workspace.getByText(/Drive CTRL with a clock or a logic input/)).toBeVisible();
  const native = page.frameLocator('iframe[title="CircuitJS schematic editor"]');
  const states = await native.locator('body').evaluate(() => {
    type Renderer = { canDraw: (element: unknown) => boolean };
    const frame = window as unknown as { CircuitJS1: CircuitJsApi; AnaCodeKiCad: Renderer };
    const api = frame.CircuitJS1;
    const analogSwitch = api.getElements().find(element => element.getType() === 'AnalogSwitchElm')!;
    const drawnByCatalog = frame.AnaCodeKiCad.canDraw(analogSwitch);
    api.setSimRunning(false);
    api.resetSimulation?.();
    api.setSimRunning(true);
    const settle = (time: number) => {
      for (let count = 0; count < 400 && api.getTime() < time; count++) api.stepSimulation?.(256, 12);
      return { time: api.getTime(), control: analogSwitch.getVoltage(2), state: analogSwitch.getInfo()[1] };
    };
    const track = settle(.0005), hold = settle(.0011);
    api.setSimRunning(false);
    return { drawnByCatalog, track, hold };
  });
  expect(states.drawnByCatalog).toBe(true);
  expect(states.track.time).toBeGreaterThanOrEqual(.0005);
  expect(states.track.control).toBeCloseTo(5);
  expect(states.track.state).toBe('closed');
  expect(states.hold.time).toBeGreaterThanOrEqual(.0011);
  expect(states.hold.control).toBeCloseTo(0);
  expect(states.hold.state).toBe('open');
});
