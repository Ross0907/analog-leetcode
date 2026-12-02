import { expect, test } from '@playwright/test';
import type { CircuitJsApi } from '../../lib/circuitjs';

test('a guest can send a question after a temporary failure without losing their draft', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/problems');
  await page.getByRole('link', { name: 'Submit a question', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Submit a question or solution', exact: true })).toBeVisible();
  await expect(page.getByRole('contentinfo')).toHaveCSS('background-color', 'rgb(30, 30, 30)');
  await page.getByRole('textbox', { name: 'Question title', exact: true }).fill('Choose the corner frequency of an RC filter');
  const statement = 'Given a 10 kΩ resistor, choose a capacitor within 5% of a 1 kHz cutoff.';
  await page.getByRole('textbox', { name: 'Problem statement', exact: true }).fill(statement);
  await page.route('**/api/contributions', route => route.fulfill({ status: 503, json: { error: 'Submissions are temporarily unavailable. Try again shortly.' } }), { times: 1 });
  const submit = page.getByRole('button', { name: 'Submit question', exact: true });
  await submit.click();
  await expect(page.getByRole('alert').filter({ hasText: 'temporarily unavailable' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Problem statement', exact: true })).toHaveValue(statement);
  await submit.click();
  const receipt = page.getByRole('region', { name: 'Question submitted', exact: true });
  await expect(receipt).toContainText('pending review');
  await expect(receipt.locator('code')).toHaveText(/^[0-9a-f-]{36}$/u);
  await expect(receipt.getByRole('heading')).toBeFocused();
});

test('an HDL problem opens the solution form with the right track and problem', async ({ page }) => {
  await page.goto('/hdl/word-multiplexer');
  await page.getByRole('link', { name: 'Submit a solution', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Solution', exact: true })).toBeChecked();
  await expect(page.getByRole('combobox', { name: 'Track', exact: true })).toHaveValue('hdl');
  await expect(page.getByRole('combobox', { name: 'Problem', exact: true })).toHaveValue('word-multiplexer');
  await page.getByRole('textbox', { name: 'Solution walkthrough', exact: true }).fill('A conditional expression selects the whole input word. I tested both values of the select bit.');
  await page.getByRole('textbox', { name: 'Verilog, SystemVerilog, or testbench (optional)', exact: true }).fill('assign y = sel ? b : a;');
  await page.getByRole('button', { name: 'Submit solution', exact: true }).click();
  const receipt = page.getByRole('region', { name: 'Solution submitted', exact: true });
  await expect(receipt).toContainText('pending review');
  await expect(receipt.getByRole('link', { name: 'Back to problem', exact: true })).toHaveAttribute('href', '/hdl/word-multiplexer');
});

test('an analog solution carries the latest edited circuit into review and preserves the working draft', async ({ page }) => {
  await page.goto('/problems/rc-high-pass');
  const share = page.getByRole('button', { name: 'Share circuit for review', exact: true });
  await expect(share).toBeEnabled({ timeout: 45_000 });
  const schematic = page.frameLocator('iframe[title="CircuitJS schematic editor"]').locator('body');
  await schematic.evaluate(() => {
    const api = (window as unknown as { CircuitJS1: CircuitJsApi }).CircuitJS1;
    const resistor = api.getElements().find(element => element.getType() === 'ResistorElm');
    if (!resistor || resistor.setEditableValue('16k')) throw new Error('Unable to edit the native resistor.');
  });
  await share.click();
  await expect(page.getByRole('combobox', { name: 'Problem', exact: true })).toHaveValue('rc-high-pass');
  const attachment = page.getByText('Current CircuitJS schematic attached', { exact: true });
  await expect(attachment).toBeVisible();
  const circuit = await page.evaluate(() => (JSON.parse(localStorage.getItem('anacode:circuitjs:rc-high-pass')!) as { circuit: string }).circuit.trim());
  expect(circuit).toMatch(/<r\b[^>]*\br="16000"/);
  await page.reload();
  await expect(attachment).toBeVisible();
  await page.getByRole('textbox', { name: 'Solution walkthrough', exact: true }).fill('I used a 16 kΩ resistor with the supplied capacitor and measured the cutoff with an AC sweep.');
  const submission = page.waitForResponse(response => new URL(response.url()).pathname === '/api/contributions' && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Submit solution', exact: true }).click();
  const response = await submission;
  expect(response.request().postDataJSON()).toMatchObject({ kind: 'solution', track: 'analog', problemSlug: 'rc-high-pass', source: circuit });
  expect(response.status()).toBe(201);
  await expect(page.getByRole('heading', { name: 'Solution submitted', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Back to problem', exact: true }).click();
  await expect(share).toBeEnabled({ timeout: 45_000 });
  const restored = await schematic.evaluate(() => (window as unknown as { CircuitJS1: CircuitJsApi }).CircuitJS1.exportCircuit());
  expect(restored).toMatch(/<r\b[^>]*\br="16000"/);
});

test('an analog question can replace the attached lab schematic with a SPICE file', async ({ page }) => {
  await page.goto('/lab');
  const propose = page.getByRole('button', { name: 'Propose a question with this circuit', exact: true });
  await expect(propose).toBeEnabled({ timeout: 45_000 });
  await propose.click();
  await expect(page.getByRole('radio', { name: 'Question', exact: true })).toBeChecked();
  await expect(page.getByRole('combobox', { name: 'Track', exact: true })).toHaveValue('analog');
  await expect(page.getByText('Current CircuitJS schematic attached', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remove attachment', exact: true }).click();
  await expect(page.getByText('Current CircuitJS schematic attached', { exact: true })).toHaveCount(0);
  const deck = 'V1 in 0 DC 5\nR1 in out 10k\nR2 out 0 10k\n.op\n.end';
  await page.locator('input[type=file]').setInputFiles({ name: 'divider.cir', mimeType: 'text/plain', buffer: Buffer.from(deck) });
  await expect(page.getByText(/divider\.cir/)).toBeVisible();
  await page.getByRole('textbox', { name: 'Question title', exact: true }).fill('Design a midpoint reference');
  await page.getByRole('textbox', { name: 'Problem statement', exact: true }).fill('Design a voltage divider that produces 2.5 V from a 5 V supply. Verify its DC operating point.');
  const submission = page.waitForResponse(response => new URL(response.url()).pathname === '/api/contributions' && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Submit question', exact: true }).click();
  const response = await submission;
  expect(response.request().postDataJSON()).toMatchObject({ kind: 'question', track: 'analog', source: deck });
  expect(response.status()).toBe(201);
  await expect(page.getByRole('heading', { name: 'Question submitted', exact: true })).toBeVisible();
});
