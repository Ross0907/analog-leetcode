import { expect, test, type Locator } from '@playwright/test';

async function measureContrast(token: Locator) {
  return token.evaluate(element => {
    const context = document.createElement('canvas').getContext('2d')!;
    const ancestors: Element[] = [];
    for (let parent: Element | null = element; parent; parent = parent.parentElement) ancestors.unshift(parent);

    function paintColor(color: string) {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    }
    function luminance() {
      const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3), channel => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    paintColor('white');
    for (const ancestor of ancestors) paintColor(getComputedStyle(ancestor).backgroundColor);
    const background = luminance();
    const color = getComputedStyle(element).color;
    paintColor(color);
    const foreground = luminance();
    return { color, ratio: (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05) };
  });
}

test('HDL syntax is legible on the active line in both themes', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('anacode-theme', 'light'));
  await page.goto('/hdl/word-multiplexer');
  const editor = page.getByRole('textbox', { name: 'Design source' });
  const source = [
    '`timescale 1ns/1ps',
    'module syntax_colors;',
    '  logic [3:0] y;',
    '  // Compare values before selecting the output.',
    '  initial $display("HDL");',
    "  assign y = a+b <= c ? c >> 4'hA : d;",
    'endmodule',
  ].join('\n');
  await editor.fill(source);
  const original = await editor.innerText();

  const root = page.locator('html');
  const editorView = page.locator('.cm-editor').filter({ has: editor });
  const activeLine = editor.locator('.cm-activeLine');
  const token = (value: string) => editor.locator('.cm-line span').filter({
    hasText: new RegExp(`^${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
  }).first();
  const syntaxTokens = ['=', '+', '<=', '?', '>>', ':', '[', 'assign', 'logic', "4'hA", '`timescale', '$display', '"HDL"', '// Compare values before selecting the output.'];

  for (const theme of ['light', 'dark'] as const) {
    if (theme === 'dark') await page.getByRole('button', { name: 'Switch to dark mode' }).click();
    await expect(root).toHaveAttribute('data-theme', theme);
    await editor.press('ControlOrMeta+End');
    await editor.press('ArrowUp');
    await expect(activeLine).toContainText('assign y');

    const { color: codeColor } = await measureContrast(activeLine);
    for (const value of syntaxTokens) {
      const element = token(value);
      await expect(element).toBeVisible();
      const { color, ratio } = await measureContrast(element);
      expect(color, `${theme} ${value} syntax color`).not.toBe(codeColor);
      expect(ratio, `${theme} ${value} contrast`).toBeGreaterThanOrEqual(4.5);
    }
    const activeGutter = editorView.locator('.cm-gutterElement.cm-activeLineGutter');
    await expect(activeGutter).toHaveText('6');
    expect((await measureContrast(activeGutter)).ratio, `${theme} active line number contrast`).toBeGreaterThanOrEqual(4.5);
  }
  expect(await editor.innerText()).toBe(original);

  const darkKeywordColor = (await measureContrast(token('module'))).color;
  for (const [tab, label] of [['tb.sv', 'Testbench source'], ['Supplied tests', 'Supplied testbench source']] as const) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    const testbench = page.getByRole('textbox', { name: label, exact: true });
    const keyword = testbench.locator('.cm-line span').filter({ hasText: /^module$/ }).first();
    await expect(keyword).toBeVisible();
    await expect(keyword).toHaveCSS('color', darkKeywordColor);
  }
});
