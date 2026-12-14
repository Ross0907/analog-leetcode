import { expect, test, type Page } from '@playwright/test';
import type { CircuitJsApi } from '../../lib/circuitjs';

type NativeWindow = Window & { CircuitJS1: CircuitJsApi };
const lowPass = `$ 4 0.000005 10.20027730826997 50 5 50 5e-11
v 128 320 128 128 0 1 1000 1 0 0 0.5
r 128 128 352 128 0 15900
c 352 128 352 320 0 0.00000001 0
g 352 320 352 352 0
g 128 320 128 352 0
207 128 128 128 96 0 vin
207 352 128 416 128 0 vout`;

async function open(page: Page, circuit: string, compact = false) {
  // An explicit empty startup circuit keeps the upstream default example from loading later.
  await page.goto(`/circuitjs/circuitjs.html?running=false&hideSidebar=true&hideInfoBox=true&cct=${encodeURIComponent('$ 4 0.000001 10 50 5 50 5e-11')}`);
  await page.waitForFunction(() => typeof (window as unknown as NativeWindow).CircuitJS1?.setTheme === 'function' && (window as unknown as { AnaCodeKiCad?: { ready: boolean } }).AnaCodeKiCad?.ready === true);
  await page.evaluate(([text, leads]) => {
    const api = (window as unknown as NativeWindow).CircuitJS1;
    api.importCircuit(text as string, false);
    if (leads) api.compactComponentLeads?.();
  }, [circuit, compact] as const);
  await page.waitForTimeout(250);
}
const screen = (page: Page, x: number, y: number) => page.evaluate(([px, py]) => {
  const api = (window as unknown as NativeWindow).CircuitJS1, rect = document.querySelector('canvas')!.getBoundingClientRect();
  return { x: rect.left + api.screenX(px), y: rect.top + api.screenY(py) };
}, [x, y] as const);
async function drag(page: Page, from: [number, number], stops: [number, number][]) {
  const start = await screen(page, ...from);
  await page.mouse.move(start.x, start.y); await page.mouse.down(); await page.waitForTimeout(180);
  for (const stop of stops) { const to = await screen(page, ...stop); await page.mouse.move(to.x, to.y, { steps: 6 }); }
  await page.mouse.up(); await page.waitForTimeout(80);
}
/** Component pins grouped by wired connection, loose wire ends, and slanted wires. */
const inspect = (page: Page) => page.evaluate(() => {
  const all = (window as unknown as NativeWindow).CircuitJS1.getElements().map(element => ({ type: element.getType(), posts: Array.from({ length: element.getPostCount() }, (_, i) => `${element.getPostX(i)},${element.getPostY(i)}`) }));
  const parent = new Map<string, string>();
  const root = (key: string): string => { const up = parent.get(key); return up === undefined || up === key ? key : root(up); };
  const uses = new Map<string, number>();
  all.forEach(element => element.posts.forEach(post => uses.set(post, (uses.get(post) ?? 0) + 1)));
  const wires = all.filter(element => /WireElm$/.test(element.type));
  wires.forEach(wire => parent.set(root(wire.posts[0]), root(wire.posts[1])));
  const groups = new Map<string, string[]>();
  const seen = new Map<string, number>();
  all.filter(element => !/WireElm$/.test(element.type)).forEach(element => {
    const number = seen.get(element.type) ?? 0; seen.set(element.type, number + 1);
    element.posts.forEach((post, index) => { const key = root(post); groups.set(key, [...(groups.get(key) ?? []), `${element.type}${number}.${index}`]); });
  });
  return {
    nets: [...groups.values()].map(group => group.sort().join(' ')).sort(),
    loose: wires.flatMap(wire => wire.posts).filter(post => uses.get(post) === 1),
    slanted: wires.filter(wire => { const [a, b] = wire.posts.map(post => post.split(',')); return a[0] !== b[0] && a[1] !== b[1]; }).length,
    wires: wires.map(wire => [...wire.posts].sort().join(' ')).sort(),
    parts: all.filter(element => !/WireElm$/.test(element.type)),
  };
});

test('overshooting a drag leaves the same clean wiring as a direct drag', async ({ page }) => {
  await open(page, lowPass, true);
  const before = await inspect(page);
  await drag(page, [352, 212], [[256, 212], [288, 260], [304, 212]]);
  const wandering = await inspect(page);
  expect(wandering.nets).toEqual(before.nets);
  expect(wandering.loose).toEqual([]);
  expect(wandering.slanted).toBe(0);
  await open(page, lowPass, true);
  await drag(page, [352, 212], [[304, 212]]);
  expect((await inspect(page)).wires).toEqual(wandering.wires);
});

test('moving any part in any direction keeps every connection and leaves no loose wire', async ({ page }) => {
  test.setTimeout(150_000);
  await open(page, lowPass, true);
  const nets = (await inspect(page)).nets;
  let seed = 7;
  const random = (limit: number) => { seed = (seed * 16807) % 2147483647; return seed % limit; };
  for (let round = 0; round < 24; round++) {
    if (round % 4 === 0) await open(page, lowPass, true);
    const parts = (await inspect(page)).parts.filter(part => part.posts.length === 2);
    const part = parts[random(parts.length)];
    const [a, b] = part.posts.map(post => post.split(',').map(Number));
    const grab: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const dx = (random(9) - 4) * 16, dy = (random(9) - 4) * 16;
    await drag(page, grab, [[grab[0] + dx * 2, grab[1] - dy], [grab[0] + dx, grab[1] + dy]]);
    const after = await inspect(page), step = `round ${round}: ${part.type} by ${dx},${dy}`;
    expect(after.loose, step).toEqual([]);
    expect(after.slanted, step).toBe(0);
    // A pin dropped exactly on another net may join it; an existing connection must never break.
    for (const net of nets) expect(after.nets.some(group => net.split(' ').every(pin => group.split(' ').includes(pin))), `${step} lost ${net}`).toBe(true);
  }
});

test('overlapping wires of different nets are never merged', async ({ page }) => {
  await open(page, `$ 4 0.000005 10.2 50 5 50 5e-11
r 64 64 64 160 0 1000
w 64 160 256 160 0
w 160 160 352 160 0
r 352 160 352 64 0 1000
r 448 64 448 160 0 1000`);
  const before = await inspect(page);
  await drag(page, [448, 112], [[448, 176]]);
  expect((await inspect(page)).nets).toEqual(before.nets);
});

test('R rotates parts and ground, and placement is full size and straight unless angled parts are allowed', async ({ page }) => {
  await open(page, `$ 4 0.000005 10.2 50 5 50 5e-11
r 96 160 192 160 0 1000
g 320 160 320 192 0`);
  const part = async (type: string, index = 0) => page.evaluate(([name, at]) => { const e = (window as unknown as NativeWindow).CircuitJS1.getElements().filter(item => item.getType() === name)[at as number] as unknown as Record<'getEndpointX' | 'getEndpointY', (end: number) => number>; return e && [e.getEndpointX(0), e.getEndpointY(0), e.getEndpointX(1), e.getEndpointY(1)]; }, [type, index] as const);
  const lead = await screen(page, 112, 160); await page.mouse.move(lead.x, lead.y);
  await page.locator('canvas').focus(); await page.keyboard.press('r');
  let r = await part('ResistorElm'); expect(r[0]).toBe(r[2]); expect(Math.abs(r[1] - r[3])).toBe(96);
  expect((await inspect(page)).parts).toHaveLength(2);
  const ground = await screen(page, 320, 172); await page.mouse.move(ground.x, ground.y); await page.keyboard.press('r');
  const g = await part('GroundElm'); expect(g.slice(0, 2)).toEqual([320, 160]); expect(g[3]).toBe(160); expect(g[2]).toBeLessThan(320);

  const place = async (from: [number, number], to: [number, number]) => {
    await page.evaluate(() => (window as unknown as NativeWindow).CircuitJS1.addElement('ResistorElm'));
    const a = await screen(page, ...from), b = await screen(page, ...to);
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 5 }); await page.mouse.up();
  };
  await place([96, 304], [224, 352]); expect(await part('ResistorElm', 1)).toEqual([96, 304, 224, 304]);
  await place([288, 304], [304, 304]); r = await part('ResistorElm', 2); expect(r[2] - r[0]).toBe(64);
  await place([384, 304], [384, 304]); r = await part('ResistorElm', 3); expect([r[2] - r[0], r[3] - r[1]]).toEqual([64, 0]);
});

test('a probe follows its net through edits and its grip can be dragged to another wire', async ({ page }) => {
  await page.goto('/problems/rc-cutoff-1khz');
  const work = page.getByRole('region', { name: 'CircuitJS schematic and simulation workspace', exact: true });
  await expect(work.getByRole('button', { name: 'Capture all probes', exact: true })).toBeEnabled({ timeout: 45_000 });
  const frame = page.frameLocator('iframe[title="CircuitJS schematic editor"]'), canvas = frame.locator('canvas').first();
  const at = async (type: string) => {
    const box = (await canvas.boundingBox())!;
    const point = await canvas.evaluate((_, name) => { const api = (window as unknown as NativeWindow).CircuitJS1, e = api.getElements().find(item => item.getType() === name)!; return { x: api.screenX((e.getPostX(0) + e.getPostX(1)) / 2), y: api.screenY((e.getPostY(0) + e.getPostY(1)) / 2) }; }, type);
    return { x: box.x + point.x, y: box.y + point.y };
  };
  const grips = work.getByRole('button', { name: /^Move probe/ });
  await expect(grips).toHaveCount(2);
  const names = await grips.evaluateAll(items => items.map(item => item.getAttribute('aria-label')));
  for (const dx of [-70, 45, -30]) {
    const from = await at('CapacitorElm');
    await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.waitForTimeout(180);
    await page.mouse.move(from.x + dx * 1.5, from.y + 20, { steps: 8 }); await page.mouse.move(from.x + dx, from.y, { steps: 5 }); await page.mouse.up();
    await page.waitForTimeout(400);
    expect(await grips.evaluateAll(items => items.map(item => item.getAttribute('aria-label')))).toEqual(names);
    // Each tip must sit on a wire or terminal of the drawing.
    const tips = await work.locator('svg[aria-label="Schematic probes"] circle[r="2.2"]').evaluateAll(items => items.map(item => { const box = item.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; }));
    const box = (await canvas.boundingBox())!;
    for (const tip of tips) expect(await canvas.evaluate((_, p) => (window as unknown as NativeWindow).CircuitJS1.hitTest!(p.x, p.y)?.distance ?? 99, { x: tip.x - box.x, y: tip.y - box.y })).toBeLessThan(4);
  }
  const body = (await grips.nth(1).locator('[data-body]').boundingBox())!, label = await grips.nth(1).getAttribute('aria-label');
  await page.mouse.move(body.x + body.width / 2, body.y + body.height / 2); await page.mouse.down();
  await page.mouse.move(body.x + 60, body.y + 70, { steps: 5 }); await page.mouse.up();
  const moved = (await grips.nth(1).locator('[data-body]').boundingBox())!;
  expect(Math.hypot(moved.x - body.x, moved.y - body.y)).toBeGreaterThan(30);
  await expect(grips.nth(1)).toHaveAttribute('aria-label', label!);
});
