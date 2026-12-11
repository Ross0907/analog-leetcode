import { expect, test } from '@playwright/test';
import type { CircuitJsApi } from '../../lib/circuitjs';

test('homepage counters retain readable contrast in dark mode', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('anacode-theme', 'dark'));
  await page.goto('/');
  const strip = page.locator('.proof-strip');
  await expect(strip).toHaveCSS('background-color', 'rgb(38, 38, 38)');
  await expect(strip.locator('strong').first()).toHaveCSS('color', 'rgb(241, 241, 241)');
  await expect(strip.locator('span').first()).toHaveCSS('color', 'rgb(213, 213, 213)');
  await expect(page.locator('.trust-row')).toHaveCSS('color', 'rgb(213, 213, 213)');
});

test('a slow editor load keeps the saved dark canvas background', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => localStorage.setItem('anacode-theme', 'dark'));
  let releaseEditor = () => {};
  const holdEditor = new Promise<void>(resolve => { releaseEditor = resolve; });
  await page.route('**/embedded/circuitjs/circuitjs.html?*', async route => {
    await holdEditor;
    await route.continue();
  });
  try {
    await page.goto('/lab', { waitUntil: 'commit' });
    const loading = page.locator('[data-editor-ready="false"]');
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(18, 18, 18)');
    await expect(loading).toHaveCSS('background-color', 'rgb(23, 25, 29)');
    await expect(loading.locator('iframe')).toHaveCSS('visibility', 'hidden');
  } finally {
    releaseEditor();
  }
  await expect(page.locator('iframe[title="CircuitJS schematic editor"]')).toBeVisible();
  await expect(page.frameLocator('iframe[title="CircuitJS schematic editor"]').locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('dragging the schematic divider previews the boundary and commits one resize', async ({ page }) => {
  await page.goto('/problems/precision-voltage-divider');
  await expect(page.getByRole('button', { name: 'Capture all probes', exact: true })).toBeEnabled();
  const frame = page.locator('iframe[title="CircuitJS schematic editor"]');
  const divider = page.getByRole('separator', { name: 'Resize schematic and instruments', exact: true });
  const before = (await frame.boundingBox())!.width;
  const handle = (await divider.boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 60);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + 75, handle.y + 60, { steps: 12 });
  await expect(divider).toHaveAttribute('data-dragging', '');
  await expect(divider).toHaveAttribute('style', /--divider-offset: 7[45]/);
  expect((await frame.boundingBox())!.width).toBeCloseTo(before, 1);
  await page.mouse.up();
  await expect(divider).not.toHaveAttribute('data-dragging', '');
  await expect.poll(async () => (await frame.boundingBox())!.width).toBeGreaterThan(before + 65);
  const resized = await divider.getAttribute('aria-valuenow');
  await page.reload();
  await expect(divider).toHaveAttribute('aria-valuenow', resized!);
});

test('compact description, schematic width/height and probe drawer remain adjustable', async ({ page }) => {
  await page.goto('/problems/precision-voltage-divider');
  await expect(page.getByRole('button', { name: 'Capture all probes', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Compact description', exact: true }).click();
  const description = page.locator('#problem-description-pane');
  const before = (await description.boundingBox())!.width;
  const problemDivider = page.getByRole('separator', { name: 'Resize problem and schematic panes' });
  await problemDivider.focus(); await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await description.boundingBox())!.width).toBeGreaterThan(before + 5);
  const frame = page.locator('iframe[title="CircuitJS schematic editor"]');
  const editorBefore = (await frame.boundingBox())!;
  const split = page.getByRole('separator', { name: 'Resize schematic and instruments', exact: true });
  await split.focus(); await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await frame.boundingBox())!.width).toBeLessThan(editorBefore.width - 5);
  const height = page.getByRole('separator', { name: 'Resize schematic height', exact: true });
  await height.focus(); await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await frame.boundingBox())!.height).toBeGreaterThan(editorBefore.height + 10);
  await page.locator('summary').filter({ hasText: 'Probes & capture settings' }).click();
  const probeDivider = page.getByRole('separator', { name: 'Resize probe settings' });
  await probeDivider.focus(); await page.keyboard.press('ArrowDown');
  await expect(probeDivider).toHaveAttribute('aria-valuenow', '230');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Capture all probes', exact: true })).toBeEnabled();
  await expect(height).toHaveAttribute('aria-valuenow', '670');
});

test('probe size and lead length track the native zoom while capture stays beside the schematic', async ({ page }) => {
  await page.goto('/problems/rc-cutoff-1khz');
  await expect(page.getByRole('button', { name: 'Capture all probes', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Circuit probes', exact: true }).click();
  const editor = page.frameLocator('iframe[title="CircuitJS schematic editor"]');
  const frame = (await (await page.locator('iframe[title="CircuitJS schematic editor"]').elementHandle()).contentFrame())!;
  const overlay = page.getByRole('button', { name: /^Move probe 1 / });
  await expect(overlay).toHaveAttribute('transform', /^translate/u);
  const geometry = () => frame.evaluate(() => {
    const api = (window as Window & { CircuitJS1: CircuitJsApi }).CircuitJS1;
    const camera = api.getViewportTransform();
    const probe = window.frameElement!.parentElement!.querySelector<SVGGElement>('[data-grip]')!;
    const marker = probe.parentElement as unknown as SVGGElement;
    const point = marker.transform.baseVal.getItem(0).matrix;
    const canvas = document.querySelector('canvas')!.getBoundingClientRect();
    const position = marker.getCTM()!;
    return {
      scale: camera.scale,
      gripScale: probe.getCTM()!.a,
      lead: marker.querySelector('[data-lead]')!.getAttribute('d'),
      error: Math.hypot(position.e - canvas.left - camera.x - point.e * camera.scale, position.f - canvas.top - camera.y - point.f * camera.scale),
    };
  });
  const before = await geometry();
  for (const [deltaY, events] of [[-4, 1], [-120, 12], [120, 12]]) {
    const previous = await geometry();
    const gesture = await frame.evaluate(async ({ deltaY, events }) => {
      const api = (window as Window & { CircuitJS1: CircuitJsApi }).CircuitJS1;
      const canvas = document.querySelector('canvas')!;
      const rect = canvas.getBoundingClientRect();
      const pointer = { clientX: Math.round(rect.left + rect.width * .65), clientY: Math.round(rect.top + rect.height * .4) };
      const x = pointer.clientX - rect.left, y = pointer.clientY - rect.top;
      const original = api.getViewportTransform();
      for (let count = 0; count < events; count++) {
        canvas.dispatchEvent(new WheelEvent('wheel', { ...pointer, deltaY, ctrlKey: true, bubbles: true, cancelable: true }));
      }
      await new Promise<void>(resolve => window.parent.requestAnimationFrame(() => resolve()));
      const camera = api.getViewportTransform();
      const anchorError = Math.hypot((x - camera.x) / camera.scale - (x - original.x) / original.scale,
        (y - camera.y) / camera.scale - (y - original.y) / original.scale);
      return { factor: camera.scale / original.scale, anchorError };
    }, { deltaY, events });
    expect(gesture.factor).toBeCloseTo(1.18 ** (-Math.max(-100, Math.min(100, deltaY * events)) / 100), 8);
    expect(gesture.anchorError).toBeLessThan(0.00001);
    const actual = await geometry();
    expect(actual.gripScale).not.toBe(previous.gripScale);
    expect(actual.gripScale / before.gripScale).toBeCloseTo(actual.scale / before.scale, 6);
    expect(actual.lead).toBe(before.lead);
    expect(actual.error).toBeLessThan(0.001);
  }
  const start = Date.now();
  await page.getByRole('button', { name: 'Capture all probes', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Captured' })).toBeVisible({ timeout: 15000 });
  expect(Date.now() - start).toBeLessThan(15000);
  const waveform = page.getByRole('region', { name: 'Oscilloscope', exact: true });
  await expect(waveform).toBeVisible();
  const drawingBounds = (await page.locator('iframe[title="CircuitJS schematic editor"]').boundingBox())!;
  const waveBounds = (await waveform.boundingBox())!;
  expect(waveBounds.x).toBeGreaterThan(drawingBounds.x + drawingBounds.width);
  // Analysis and acquisition controls share this pane. Keep the complete plot
  // visible beside the drawing rather than assuming an older toolbar height.
  // The schematic toolbar is a single compact row, so the drawing starts higher
  // than the instrument controls; the viewport check below guards visibility.
  expect(waveBounds.y).toBeLessThan(drawingBounds.y + 300);
  const plotBounds = (await waveform.locator('canvas').boundingBox())!;
  expect(plotBounds.y + plotBounds.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await expect(editor.locator('canvas').first()).toBeVisible();
  await page.screenshot({ path: '.tmp/refined-workbench-light.png', fullPage: false });
});

test('schematic-only light mode leaves the dark instrument theme unchanged', async ({ page }) => {
  await page.goto('/lab');
  await expect(page.getByRole('button', { name: 'Capture all probes', exact: true })).toBeEnabled();
  const toDark = page.getByRole('button', { name: 'Switch to dark mode', exact: true });
  if (await toDark.count()) await toDark.click();
  await page.getByRole('combobox', { name: 'Schematic theme', exact: true }).selectOption('light');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const native = page.frameLocator('iframe[title="CircuitJS schematic editor"]');
  await expect(native.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Capture all probes', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Oscilloscope', exact: true })).toHaveAttribute('data-theme', 'dark');
  await page.screenshot({ path: '.tmp/refined-workbench-paper-dark.png', fullPage: false });
});
