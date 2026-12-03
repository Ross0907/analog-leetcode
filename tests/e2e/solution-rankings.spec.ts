import { expect, test } from '@playwright/test';
import { solutionRankingMetrics, type SolutionRankingResponse } from '../../lib/solution-ranking';

const problem = 'precision-voltage-divider';

test('a guest can submit directly from the editor and compare the accepted circuit in place', async ({ page }) => {
  await page.goto(`/problems/${problem}`);
  await page.getByRole('button', { name: 'Hide description', exact: true }).click();
  const submit = page.getByRole('button', { name: 'Submit circuit', exact: true });
  await expect(submit).toBeEnabled({ timeout: 45_000 });
  const response = page.waitForResponse(item => new URL(item.url()).pathname === '/api/grade' && item.request().method() === 'POST');
  await submit.click();
  const verdict = await (await response).json();
  expect(verdict).toMatchObject({ passed: true, authenticated: false, persisted: false, ranking: { components: 2, power: expect.any(Number) } });
  await expect(page).toHaveURL(/\/problems\/precision-voltage-divider$/);
  const result = page.getByRole('region', { name: 'Submission result', exact: true });
  await expect(result.getByText('Accepted', { exact: true })).toBeVisible();
  await result.getByText(/of \d+ checks passed$/).click();
  const diagnostics = result.locator('.grade-diagnostics');
  await expect(diagnostics).toBeVisible();
  await expect(diagnostics).toContainText('Required topology');
  await result.getByText(/of \d+ checks passed$/).click();
  await expect(result.getByRole('link', { name: 'Sign in to rank (new tab)' })).toHaveAttribute('href', /return_to=%2Fproblems%2Fprecision-voltage-divider/);
  const comparison = result.getByRole('region', { name: 'Ranking comparison', exact: true });
  await expect(comparison.getByLabel('Compare by')).toHaveValue('power');
  await expect(comparison.getByText('This submission', { exact: true })).toBeVisible();
  await comparison.getByLabel('Compare by').selectOption('components');
  await expect(comparison.getByText('2 parts', { exact: true }).first()).toBeVisible();
  await result.getByRole('button', { name: 'Hide results' }).click();
  await expect(comparison).toBeHidden();
  await result.getByRole('button', { name: 'Show results' }).click();
  await expect(comparison).toBeVisible();
  await comparison.getByRole('link', { name: 'Full rankings', exact: true }).click();
  await expect(page).toHaveURL(/\/leaderboard\?problem=precision-voltage-divider$/);
  await expect(page.getByLabel('Compare by')).toHaveValue('power');
  await page.getByLabel('Compare by').selectOption('components');
  await expect(page.getByText(/The fixed topology gives each accepted design the same count/)).toBeVisible();
});

test('rankings show the selected metric, tied places, and the personal best distribution bucket', async ({ page }) => {
  const metrics = solutionRankingMetrics(problem);
  const power: SolutionRankingResponse = {
    metric: metrics.find(metric => metric.id === 'power')!, total: 3,
    entries: [
      { rank: 1, alias: 'Designer A13', value: .4, isYou: true },
      { rank: 1, alias: 'Designer B82', value: .4, isYou: false },
      { rank: 3, alias: 'Designer C36', value: 1.2, isYou: false },
    ],
    histogram: [{ lower: .4, upper: .8, count: 2 }, { lower: .8, upper: 1.2, count: 1 }],
    personalBest: { rank: 1, value: .4, percentile: 50, tied: 2 },
  };
  const components: SolutionRankingResponse = {
    metric: metrics.find(metric => metric.id === 'components')!, total: 3,
    entries: power.entries.map(entry => ({ ...entry, rank: 1, value: 2 })),
    histogram: [{ lower: 2, upper: 2, count: 3 }],
    personalBest: { rank: 1, value: 2, percentile: 0, tied: 3 },
  };
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.route(`**/api/solution-rankings/${problem}?*`, route => {
    const metric = new URL(route.request().url()).searchParams.get('metric');
    return route.fulfill({ json: metric === 'components' ? components : power });
  });
  await page.goto(`/leaderboard?problem=${problem}`);
  const table = page.getByRole('table', { name: 'Top solutions by Worst-case divider power', exact: true });
  await expect(table.getByRole('row').filter({ hasText: 'You' })).toContainText('0.4 mW');
  await expect(table.getByRole('row').filter({ hasText: 'Designer B82' })).toContainText('#1');
  await expect(table.getByRole('row').filter({ hasText: 'Designer C36' })).toContainText('#3');
  await expect(page.getByText('Better than 50% of other designers', { exact: true })).toBeVisible();
  const histogram = page.getByRole('group', { name: 'Distribution buckets', exact: true });
  await expect(histogram.getByRole('button').first()).toHaveAttribute('data-personal', 'true');
  await histogram.getByRole('button', { name: /1 designer$/ }).click();
  await expect(histogram.getByRole('button', { name: /1 designer$/ })).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: test.info().outputPath('solution-rankings.png'), fullPage: true });
  await page.getByLabel('Compare by').selectOption('components');
  await expect(page.getByRole('table', { name: 'Top solutions by Component count', exact: true }).getByRole('row').filter({ hasText: 'You' })).toContainText('2 parts');
  await expect(histogram.getByRole('button', { name: '2 parts · 3 designers', exact: true })).toBeVisible();
});
