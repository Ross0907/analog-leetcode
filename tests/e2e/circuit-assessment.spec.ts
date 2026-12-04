import { expect, test } from '@playwright/test';
import type { CircuitJsApi } from '../../lib/circuitjs';
import { SIMULATOR_RUN_TIMEOUT_MS, SIMULATOR_WORKER_INITIALIZATION_TIMEOUT_MS } from '../../lib/simulator-contract';

const solverTimeout = SIMULATOR_WORKER_INITIALIZATION_TIMEOUT_MS + SIMULATOR_RUN_TIMEOUT_MS + 5_000;

test('Submit circuit runs lesson targets on the live schematic and clears stale verdicts', async ({ page }) => {
  test.setTimeout(120_000);
  const attempts: {
    problemSlug: string;
    idempotencyKey: string;
    simulation: { circuit: string; checks: { id: string; value: number | null }[] };
  }[] = [];
  await page.route('**/api/grade', route => {
    attempts.push(route.request().postDataJSON());
    return attempts.length === 1 ? route.abort() : route.continue();
  });
  await page.goto('/problems/rc-pulse-rise-recovery');
  const workspace = page.getByRole('region', { name: 'CircuitJS schematic and simulation workspace', exact: true });
  const submit = workspace.getByRole('button', { name: 'Submit circuit', exact: true });
  const verdict = workspace.getByRole('region', { name: 'Circuit design checks', exact: true });
  await expect(submit).toBeEnabled({ timeout: 45_000 });

  await workspace.getByRole('button', { name: 'SPICE settings', exact: true }).click();
  await workspace.getByLabel('SPICE analysis source', { exact: true }).selectOption('deck');
  await workspace.getByRole('button', { name: 'Run simulation', exact: true }).click();
  await expect(workspace.getByText('Transient response ready above.', { exact: true })).toBeVisible({ timeout: solverTimeout });
  await expect(verdict.getByRole('heading')).toHaveCount(0);
  expect(attempts).toHaveLength(0);

  await workspace.getByLabel('Schematic analysis type', { exact: true }).selectOption('operating-point');
  await submit.click();
  await expect(verdict.getByRole('heading', { name: 'Needs work', exact: true })).toBeVisible({ timeout: solverTimeout });
  await expect(verdict.getByRole('listitem').filter({ hasText: 'Charging at 1.2 ms' }).getByText('Fail', { exact: true })).toBeVisible();
  await verdict.getByRole('button', { name: 'Retry save', exact: true }).click();
  await expect(verdict.getByText('Guest result. Sign in to save your attempts.')).toBeVisible();
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual(attempts[0]);
  expect(attempts[0].problemSlug).toBe('rc-pulse-rise-recovery');
  expect(attempts[0].simulation.circuit.trim()).toMatch(/^(?:\$ |<cir[\s>])/);
  expect(attempts[0].simulation.checks).toEqual([
    { id: expect.any(String), value: expect.any(Number) },
    { id: expect.any(String), value: expect.any(Number) },
  ]);

  const editor = page.frameLocator('iframe[title="CircuitJS schematic editor"]').locator('body');
  await editor.evaluate(() => {
    const api = (window as unknown as { CircuitJS1: CircuitJsApi }).CircuitJS1;
    api.setSimRunning(false);
    const capacitor = api.getElements().find(element => element.getType() === 'CapacitorElm');
    if (!capacitor || capacitor.setEditableValue('47n')) throw new Error('Unable to edit the native capacitor.');
  });
  await expect(verdict.getByRole('heading')).toHaveCount(0);
  await submit.click();
  await expect(verdict.getByRole('heading', { name: 'Simulation tests passed', exact: true })).toBeVisible({ timeout: solverTimeout });
  await expect(verdict.getByText('Pass', { exact: true })).toHaveCount(2);
  await expect(verdict.getByText('Guest result. Sign in to save your attempts.')).toBeVisible();
  expect(attempts).toHaveLength(3);
  expect(attempts[2].idempotencyKey).not.toBe(attempts[0].idempotencyKey);
  expect(attempts[2].simulation.circuit).not.toBe(attempts[0].simulation.circuit);
  await expect(workspace.getByLabel('Schematic analysis type', { exact: true })).toHaveValue('operating-point');
});
