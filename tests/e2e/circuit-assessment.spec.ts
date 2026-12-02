import { expect, test } from '@playwright/test';
import type { CircuitJsApi } from '../../lib/circuitjs';

test('Submit circuit runs lesson targets on the live schematic and clears stale verdicts', async ({ page }) => {
  await page.goto('/problems/rc-pulse-rise-recovery');
  const workspace = page.getByRole('region', { name: 'CircuitJS schematic and simulation workspace', exact: true });
  const submit = workspace.getByRole('button', { name: 'Submit circuit', exact: true });
  const verdict = workspace.getByRole('region', { name: 'Circuit design checks', exact: true });
  await expect(submit).toBeEnabled({ timeout: 45_000 });

  await workspace.getByRole('button', { name: 'SPICE settings', exact: true }).click();
  await workspace.getByLabel('SPICE analysis source', { exact: true }).selectOption('deck');
  await workspace.getByRole('button', { name: 'Run simulation', exact: true }).click();
  await expect(workspace.getByText('Transient response ready above.', { exact: true })).toBeVisible();
  await expect(verdict.getByRole('heading')).toHaveCount(0);

  await workspace.getByLabel('Schematic analysis type', { exact: true }).selectOption('operating-point');
  await submit.click();
  await expect(verdict.getByRole('heading', { name: 'Needs work', exact: true })).toBeVisible();
  await expect(verdict.getByRole('listitem').filter({ hasText: 'Charging at 1.2 ms' }).getByText('Fail', { exact: true })).toBeVisible();

  const editor = page.frameLocator('iframe[title="CircuitJS schematic editor"]').locator('body');
  await editor.evaluate(() => {
    const api = (window as unknown as { CircuitJS1: CircuitJsApi }).CircuitJS1;
    api.setSimRunning(false);
    const capacitor = api.getElements().find(element => element.getType() === 'CapacitorElm');
    if (!capacitor || capacitor.setEditableValue('47n')) throw new Error('Unable to edit the native capacitor.');
  });
  await expect(verdict.getByRole('heading')).toHaveCount(0);
  await submit.click();
  await expect(verdict.getByRole('heading', { name: 'Simulation tests passed', exact: true })).toBeVisible();
  await expect(verdict.getByText('Pass', { exact: true })).toHaveCount(2);
  await expect(workspace.getByLabel('Schematic analysis type', { exact: true })).toHaveValue('operating-point');
});
