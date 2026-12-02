import { expect, test } from '@playwright/test';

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
