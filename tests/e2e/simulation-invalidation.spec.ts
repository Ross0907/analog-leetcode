import { expect, test, type Page } from '@playwright/test';
import type { CircuitJsApi } from '../../lib/circuitjs';
import { CIRCUITJS_STARTERS } from '../../lib/circuitjs-starters';

async function openDivider(page: Page) {
  await page.goto('/problems/precision-voltage-divider');
  const workspace = page.getByRole('region', { name: 'CircuitJS schematic and simulation workspace', exact: true });
  // The starter's automatic record can briefly take over the native editor.
  await expect(workspace.locator('p[role="status"]')).toContainText(/Captured [\d,]+ solver samples/, { timeout: 45_000 });
  await expect(workspace.getByRole('button', { name: 'Capture all probes', exact: true })).toBeEnabled({ timeout: 45_000 });
  const native = page.frameLocator('iframe[title="CircuitJS schematic editor"]').locator('body');
  return { workspace, native };
}

test('failed preparation remains visible after a fresh paused native graph is analyzed', async ({ page }) => {
  const { workspace, native } = await openDivider(page);
  const unsupported = CIRCUITJS_STARTERS['precision-voltage-divider'].replace('r 352 112 352 224 0 10000', 's 352 112 352 224 0 0 false');
  const importPaused = () => native.evaluate((_, text) => {
    const api = (window as unknown as { CircuitJS1: CircuitJsApi }).CircuitJS1;
    api.setSimRunning(false);
    api.importCircuit(text, false);
    return { running: api.isRunning(), switches: api.getElements().filter(element => element.getType() === 'SwitchElm').length };
  }, unsupported);

  expect(await importPaused()).toEqual({ running: false, switches: 1 });
  await workspace.getByRole('button', { name: 'Run simulation', exact: true }).click();
  const conversionError = workspace.getByText('Switch is not supported by SPICE conversion yet. Use native live measurements for this component.', { exact: true });
  await expect(conversionError).toBeVisible();
  // A one-time visibility assertion can pass just before deferred invalidation
  // clears the diagnostic. Cross several native metadata publication turns.
  await page.waitForTimeout(500);
  await expect(conversionError).toBeVisible();
  await expect(workspace.locator('.result-footer')).toHaveCount(0);

  expect(await importPaused()).toEqual({ running: false, switches: 1 });
  const submit = page.getByRole('button', { name: 'Submit circuit', exact: true });
  await submit.click();
  const grade = workspace.locator('.grade-card.submission-issue');
  await expect(grade).toContainText('Switch is available for simulation but unsupported by this fixed-topology grader.');
  await page.waitForTimeout(500);
  await expect(grade).toContainText('Switch is available for simulation but unsupported by this fixed-topology grader.');
  await expect(workspace.locator('.grade-score')).toHaveCount(0);
  await expect(submit).toBeEnabled();
  expect(await native.evaluate(() => (window as unknown as { CircuitJS1: CircuitJsApi }).CircuitJS1.isRunning())).toBe(false);
});

test('reset discards a delayed real grading response and permits a subsequent check', async ({ page }) => {
  const { workspace } = await openDivider(page);
  const submit = page.getByRole('button', { name: 'Submit circuit', exact: true });
  let releaseResponse!: () => void;
  const responseGate = new Promise<void>(resolve => { releaseResponse = resolve; });
  let reportServerResult!: (result: { status: number; passed: boolean }) => void;
  const serverResult = new Promise<{ status: number; passed: boolean }>(resolve => { reportServerResult = resolve; });
  await page.route('**/api/grade', async route => {
    // Exercise the real server's grader, delaying delivery only. No grade or
    // solver data is fabricated by this regression.
    const response = await route.fetch();
    const result = await response.json() as { passed: boolean };
    reportServerResult({ status: response.status(), passed: result.passed });
    await responseGate;
    await route.fulfill({ response });
  }, { times: 1 });
  try {
    await submit.click();
    expect(await serverResult).toEqual({ status: 200, passed: true });
    await expect(page.getByRole('button', { name: 'Submitting…', exact: true })).toBeDisabled();
    await workspace.getByRole('button', { name: 'Reset simulation', exact: true }).click();
    await expect(submit).toBeEnabled();
    await expect(workspace.locator('.grade-card')).toHaveCount(0);
    const delivered = page.waitForResponse(response => new URL(response.url()).pathname === '/api/grade' && response.request().method() === 'POST');
    releaseResponse();
    await (await delivered).finished();
    await page.waitForTimeout(300);
    await expect(workspace.locator('.grade-card')).toHaveCount(0);
    await expect(submit).toBeEnabled();

    await submit.click();
    await expect(workspace.locator('.grade-card.passed')).toContainText('Fixed-topology check passed', { timeout: 20_000 });
  } finally {
    releaseResponse();
    await page.unrouteAll({ behavior: 'wait' });
  }
});

test('retrying an unconfirmed circuit submission reuses its original request key', async ({ page }) => {
  const { workspace } = await openDivider(page);
  const submit = page.getByRole('button', { name: 'Submit circuit', exact: true });
  let previousKey: string | undefined;
  await page.route('**/api/grade', async route => {
    previousKey = route.request().postDataJSON().idempotencyKey;
    await route.fulfill({ status: 503, json: { error: 'Grading is temporarily unavailable. Try again shortly.' } });
  }, { times: 1 });
  await submit.click();
  await expect(workspace.locator('.submission-issue')).toContainText('Submission could not finish');
  await expect(workspace.locator('.grade-score')).toHaveCount(0);
  expect(previousKey).toBeTruthy();

  const retry = page.waitForResponse(response => new URL(response.url()).pathname === '/api/grade' && response.request().method() === 'POST');
  await submit.click();
  const response = await retry;
  expect(response.status()).toBe(200);
  expect(response.request().postDataJSON().idempotencyKey).toBe(previousKey);
  await expect(workspace.locator('.grade-card.passed')).toContainText('Guest result.');
});
