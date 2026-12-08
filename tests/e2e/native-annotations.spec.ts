import { test, expect, type Page } from '@playwright/test';
import type { CircuitJsApi } from '../../lib/circuitjs';
import { CIRCUITJS_STARTERS } from '../../lib/circuitjs-starters';
import { neutralCircuitJsPresentation } from '../../lib/circuitjs';

const circuit = `$ 4 0.000005 10 50 5 50 5e-11
v 96 240 96 80 0 0 40 10 0 0 0.5
w 96 80 160 80 0
r 160 80 320 80 0 1000
r 320 80 320 240 0 1000
w 320 240 96 240 0
g 96 240 96 288 0
207 320 80 320 32 4 output
207 480 80 528 80 4 output
r 480 80 480 240 0 1000000000
g 480 240 480 272 0`;

async function open(page: Page, text = circuit) {
  await page.goto(`/circuitjs/circuitjs.html?running=false&hideSidebar=true&hideInfoBox=true&cct=${encodeURIComponent('$ 4 0.000001 10 50 5 50 5e-11')}`);
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as {CircuitJS1?: CircuitJsApi}).CircuitJS1?.getElements === 'function' && Boolean((window as unknown as {AnaCodeKiCad?:{ready:boolean}}).AnaCodeKiCad?.ready))).toBe(true);
  await page.evaluate(text => { const a=(window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1; a.importCircuit(text,false); a.setTheme('light'); a.setSimRunning(true); },text);
  await expect.poll(() => page.evaluate(() => (window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1.getElements().filter(e=>e.getType()==='ResistorElm').length)).toBeGreaterThan(0);
}
async function point(page: Page,x:number,y:number) { return page.evaluate(({x,y})=>{const a=(window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1,r=document.querySelector('canvas')!.getBoundingClientRect();return{x:r.left+a.screenX(x),y:r.top+a.screenY(y)};},{x,y}); }
async function xml(page: Page) { return page.evaluate(() => (window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1.exportCircuit()); }

async function hoverCaption(page: Page, x: number, y: number, expectedType: string) {
  await expect.poll(async () => {
    const target = await point(page, x, y);
    await page.mouse.move(target.x, target.y);
    return page.evaluate(() => (window as unknown as { CircuitJS1: CircuitJsApi }).CircuitJS1.getHoveredElement()?.getType());
  }).toBe(expectedType);
}

test('viewport zoom paints immediately without advancing the running circuit', async ({ page }) => {
  await open(page);
  const zoom = await page.evaluate(() => {
    const api = (window as unknown as { CircuitJS1: CircuitJsApi }).CircuitJS1;
    const before = api.getViewportTransform();
    const time = api.getTime();
    const previousUpdate = api.onupdate;
    let paints = 0;
    api.onupdate = current => { paints++; previousUpdate?.(current); };
    try {
      api.zoomAt(1.1, 200, 100);
      const after = api.getViewportTransform();
      return { paints, factor: after.scale / before.scale, elapsed: api.getTime() - time, running: api.isRunning() };
    } finally {
      api.onupdate = previousUpdate;
    }
  });
  expect(zoom.paints).toBe(1);
  expect(zoom.factor).toBeCloseTo(1.1, 8);
  expect(zoom.elapsed).toBe(0);
  expect(zoom.running).toBe(true);
});

test('value text drags independently, saves and undoes; double click changes the real native value',async({page})=>{
  await open(page); const start=await point(page,240,60), end=await point(page,270,20);
  const initial=await xml(page);
  await page.mouse.move(start.x,start.y); await page.mouse.down(); await page.mouse.move(end.x,end.y,{steps:8}); await page.mouse.up();
  let saved=await xml(page); expect(saved).toContain('atx="30"'); expect(saved).toContain('aty="-40"');
  expect(await page.evaluate(()=>{const a=(window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1,e=a.getElements().find(e=>e.getType()==='ResistorElm')!;return [e.getPostX(0),e.getPostY(0),e.getPostX(1),e.getPostY(1)];})).toEqual([160,80,320,80]);
  await page.keyboard.press('Control+z'); await expect.poll(()=>xml(page)).toBe(initial);
  await page.keyboard.press('Control+y'); await expect.poll(()=>xml(page)).toBe(saved);
  // Redo imports the saved drawing and fits its new caption bounds. Reproject
  // the saved world position instead of clicking the pre-import screen pixel.
  await hoverCaption(page, 270, 20, 'ResistorElm');
  const restored = await point(page, 270, 20);
  await page.mouse.dblclick(restored.x,restored.y); const input=page.getByRole('textbox',{name:'Resistance (ohms)',exact:true});
  await expect(input).toBeVisible(); await input.fill('2k'); await input.press('Enter');
  await expect.poll(()=>page.evaluate(()=>{const a=(window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1;return a.getElements().find(e=>e.getType()==='ResistorElm'&&e.getPostX(0)===320)?.getVoltage(0);})).toBeCloseTo(10/3,5);
  saved=await xml(page); await page.evaluate(text=>(window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1.importCircuit(text,false),saved);
  expect(await xml(page)).toContain('aty="-40"');
  await page.screenshot({path:'.tmp/native-annotations-value.png'});
});

test('net label text clears its wire, rotates and drags with native XML undo and electrical name intact',async({page})=>{
  await open(page);
  const initial=await xml(page);
  expect(await page.evaluate(()=>{const a=(window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1,l=a.getElements().filter(e=>e.getType()==='LabeledNodeElm');return l[0].getNodeId(0)===l[1].getNodeId(0);})).toBe(true);
  await page.evaluate(()=>{const a=(window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1;return a.getElements().find(e=>e.getType()==='LabeledNodeElm')!.setLabelAngle!(90);});
  expect(await xml(page)).toContain('ata="90"');
  await page.keyboard.press('Control+z'); await expect.poll(()=>xml(page)).toBe(initial);
  await page.keyboard.press('Control+y'); await expect.poll(()=>xml(page)).toContain('ata="90"');
  await page.evaluate(()=>{const a=(window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1;return a.getElements().find(e=>e.getType()==='LabeledNodeElm')!.setLabelAngle!(0);});
  await hoverCaption(page, 357, 49, 'LabeledNodeElm');
  const end=await point(page,397,9);
  await page.mouse.down();await page.mouse.move(end.x,end.y,{steps:8});await page.mouse.up();
  const saved=await xml(page);expect(saved).toContain('atx="40"');expect(saved).toContain('aty="-40"');
  await page.evaluate(text=>(window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1.importCircuit(text,false),saved);
  await expect.poll(()=>page.evaluate(()=>{const a=(window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1,l=a.getElements().filter(e=>e.getType()==='LabeledNodeElm');return l[0].getNodeId(0)===l[1].getNodeId(0)&&l[0].getNodeId(0)>0;})).toBe(true);
  await page.screenshot({path:'.tmp/native-annotations-label.png'});
});

test('selected op amp has no phantom center-input handle',async({page})=>{
  await open(page,`${circuit}\na 608 160 736 160 0 15 -15 1000000 0 0 100000`);
  const center=await point(page,608,160),body=await point(page,670,160);await page.mouse.move(body.x,body.y);
  await expect.poll(()=>page.evaluate(()=> (window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1.getHoveredElement()?.getType())).toBe('OpAmpElm');
  await page.waitForTimeout(100);
  const selected=await page.evaluate(({x,y})=>{const canvas=document.querySelector('canvas')!,r=canvas.getBoundingClientRect(),ctx=canvas.getContext('2d')!,sx=canvas.width/r.width,sy=canvas.height/r.height;const p=ctx.getImageData(Math.round((x-r.left)*sx)-2,Math.round((y-r.top)*sy)-2,5,5).data;let yellow=0;for(let i=0;i<p.length;i+=4)if(p[i]>190&&p[i+1]>110&&p[i+1]<210&&p[i+2]<140)yellow++;return yellow;},center);
  expect(selected).toBe(0);await page.screenshot({path:'.tmp/native-annotations-opamp-selected.png'});
});

test('op-amp marks clear the triangle and long saved connections draw as wires', async ({ page }) => {
  await open(page, `${circuit}\na 608 160 736 160 0 15 -15 1000000 0 0 100000`);
  const geometry = await page.evaluate(async () => {
    const api = (window as unknown as { CircuitJS1: CircuitJsApi }).CircuitJS1;
    const opAmp = api.getElements().find(element => element.getType() === 'OpAmpElm')!;
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 72;
    const context = canvas.getContext('2d')!;
    const inputX = 16;
    const centerY = canvas.height / 2;
    context.translate(inputX - opAmp.getPostX(0), centerY - opAmp.getPostY(2));
    const rendererUrl = '/analog-canvas/renderer.js';
    const { createAnalogCanvasRenderer } = await import(rendererUrl);
    const renderer = await createAnalogCanvasRenderer();
    renderer.setTheme('light');
    if (!renderer.draw(context, opAmp, true)) throw new Error('Wide op-amp presentation unavailable.');

    function inkRuns(y: number) {
      const { data } = context.getImageData(0, Math.floor(y), canvas.width, 1);
      const runs: Array<{ start: number; end: number }> = [];
      for (let x = 0; x < canvas.width; x++) {
        if (data[4 * x + 3] < 128) continue;
        const last = runs.at(-1);
        if (last?.end === x - 1) last.end = x;
        else runs.push({ start: x, end: x });
      }
      return runs;
    }

    const [back, output] = inkRuns(centerY);
    const markGaps = [0, 1].map(pin => {
      const inputOffset = opAmp.getPostY(pin) - opAmp.getPostY(2);
      const [edge, mark, slope] = inkRuns(centerY + inputOffset * 0.85);
      return mark && slope ? [mark.start - edge.end, slope.start - mark.end] : [];
    });
    const outputX = inputX + opAmp.getPostX(2) - opAmp.getPostX(0);
    const leadInk = [0, 1, 2].map(pin => [...context.getImageData(
      pin < 2 ? inputX + 8 : outputX - 8, centerY + opAmp.getPostY(pin) - opAmp.getPostY(2), 1, 1,
    ).data].slice(0, 3));
    return {
      triangleWidth: output.start - back.start,
      outputEnd: output.end,
      nativeOutput: outputX,
      leadInk,
      inputEnds: [0, 1].map(pin => inkRuns(centerY + opAmp.getPostY(pin) - opAmp.getPostY(2))[0]?.start),
      markGaps,
    };
  });
  expect(Math.abs(geometry.triangleWidth - 51.961524 * .8)).toBeLessThan(3);
  expect(Math.abs(geometry.outputEnd - geometry.nativeOutput)).toBeLessThan(2);
  expect(geometry.leadInk).toEqual([[37, 43, 50], [37, 43, 50], [37, 43, 50]]);
  for (const input of geometry.inputEnds) expect(Math.abs((input ?? 0) - 16)).toBeLessThan(2);
  for (const gaps of geometry.markGaps) {
    expect(gaps).toHaveLength(2);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(2);
  }
});

test('op-amp starter compaction reconnects each old terminal with a native wire', async ({ page }) => {
  await open(page, CIRCUITJS_STARTERS['inverting-gain-stage']);
  const layout = await page.evaluate(() => {
    const api = (window as unknown as { CircuitJS1: CircuitJsApi }).CircuitJS1;
    const opAmp = api.getElements().find(element => element.getType() === 'OpAmpElm')!;
    const pins = () => [0, 1, 2].map(post => ({ x: opAmp.getPostX(post), y: opAmp.getPostY(post) }));
    const oldPins = pins();
    api.compactComponentLeads!();
    api.ensureAnalyzed!();
    const newPins = pins();
    const wires = api.getElements().filter(element => element.getType() === 'WireElm');
    const connected = newPins.map((pin, index) => {
      const old = oldPins[index];
      const wire = wires.find(element => element.getPostX(0) === old.x && element.getPostY(0) === old.y
        && element.getPostX(1) === pin.x && element.getPostY(1) === pin.y);
      return !!wire && wire.getNodeId(0) >= 0 && wire.getNodeId(0) === opAmp.getNodeId(index);
    });
    return {
      span: newPins[2].x - newPins[0].x,
      straight: newPins.every((pin, index) => pin.y === oldPins[index].y),
      connected,
      runsAgain: api.compactComponentLeads!(),
    };
  });
  expect(layout).toEqual({ span: 64, straight: true, connected: [true, true, true], runsAgain: 0 });
});

test('transistor selection shows only real terminals and keeps the net labels clear', async ({ page }) => {
  await open(page, CIRCUITJS_STARTERS['bjt-bias-across-beta']);
  const device = await page.evaluate(() => {
    const api = (window as unknown as { CircuitJS1: CircuitJsApi }).CircuitJS1;
    const bjt = api.getElements().find(element => element.getType() === 'TransistorElm' || element.getType() === 'NTransistorElm')!;
    const pins = () => [0, 1, 2].map(i => ({ x: bjt.getPostX(i), y: bjt.getPostY(i) }));
    const before = pins();
    api.compactComponentLeads!();
    api.ensureAnalyzed!();
    const after = pins();
    const extension = api.getElements().find(element => element.getType() === 'WireElm'
      && element.getPostX(0) === before[0].x && element.getPostY(0) === before[0].y
      && element.getPostX(1) === after[0].x && element.getPostY(1) === after[0].y);
    return { before, after, attached: bjt.getNodeId(0) >= 0 && extension?.getNodeId(0) === bjt.getNodeId(0) };
  });
  expect(device.after.slice(1)).toEqual(device.before.slice(1));
  expect(device.after[1].x - device.after[0].x).toBe(32);
  expect(device.attached).toBe(true);
  const midpoint = { x: device.after[1].x, y: (device.after[1].y + device.after[2].y) / 2 };
  const target = await point(page, midpoint.x - 12, midpoint.y);
  await page.mouse.move(target.x, target.y);
  await expect.poll(() => page.evaluate(() => (window as unknown as { CircuitJS1: CircuitJsApi }).CircuitJS1.getHoveredElement()?.getType())).toMatch(/TransistorElm$/);
  const painting = await page.evaluate(({ after, midpoint }) => new Promise<{ middle: number; terminalInk: number[]; labels: string[] }>(resolve => {
    const api = (window as unknown as { CircuitJS1: CircuitJsApi }).CircuitJS1;
    const canvas = document.querySelector('canvas')!;
    const rect = canvas.getBoundingClientRect();
    const context = canvas.getContext('2d')!;
    const labels: string[] = [];
    const fillText = context.fillText;
    context.fillText = function(text, ...args: [number, number, number?]) {
      if (this.globalAlpha > 0) labels.push(text);
      fillText.call(this, text, ...args);
    };
    const countHighlight = ({ x, y }: { x: number; y: number }, radius: number) => {
      const sx = canvas.width / rect.width, sy = canvas.height / rect.height;
      const data = context.getImageData(Math.round(api.screenX(x) * sx) - radius, Math.round(api.screenY(y) * sy) - radius, radius * 2 + 1, radius * 2 + 1).data;
      let amount = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] > 140 && data[i + 1] > 65 && data[i + 2] < 130 && data[i] > data[i + 1] * 1.25) amount++;
      return amount;
    };
    api.onupdate = () => {
      api.onupdate = undefined;
      context.fillText = fillText;
      resolve({ middle: countHighlight(midpoint, 2), terminalInk: after.map(terminal => countHighlight(terminal, 6)), labels });
    };
  }), { after: device.after, midpoint });
  expect(painting.middle).toBe(0);
  expect(painting.terminalInk.every(amount => amount > 0)).toBe(true);
  expect(painting.labels).toEqual(expect.arrayContaining(['vc', 've']));
  expect(painting.labels.filter(label => /^[BCE]$/u.test(label))).toEqual([]);
});

test('live scalar wire current is solved before every accepted timestep callback',async({page})=>{
  await open(page,circuit.replace('0 0 40 10 0 0 0.5','0 1 1000 10 0 0 0.5'));
  const result=await page.evaluate(()=>new Promise<{error:number,span:number,count:number}>(resolve=>{
    const a=(window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1;
    const r=a.getElements().find(e=>e.getType()==='ResistorElm')!,w=a.getElements().find(e=>e.getType()==='WireElm')!;
    const values:number[]=[], errors:number[]=[];
    a.ontimestep=()=>{
      values.push(w.getCurrent());errors.push(Math.abs(w.getCurrent()-r.getCurrent()));
      if(values.length>=128){a.ontimestep=undefined;a.setSimRunning(false);resolve({error:Math.max(...errors),span:Math.max(...values)-Math.min(...values),count:values.length});}
    };a.setSimRunning(true);
  }));
  expect(result.count).toBe(128);expect(result.span).toBeGreaterThan(.001);expect(result.error).toBeLessThan(1e-10);
});

test('dark MOS presentation and rotated flag label preserve native posts and net identity',async({page})=>{
  await open(page);
  await page.evaluate(text=>{const a=(window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1;a.importCircuit(text,false);a.setTheme('dark');a.setSimRunning(false);a.ensureAnalyzed?.();},neutralCircuitJsPresentation(CIRCUITJS_STARTERS['cmos-inverter-trip-point']));
  const shortened = await page.evaluate(() => {
    const api = (window as unknown as { CircuitJS1: CircuitJsApi }).CircuitJS1;
    const devices = api.getElements().filter(element => /MosfetElm$/u.test(element.getType()));
    const pinPositions = (element: (typeof devices)[number]) => [1, 2].map(pin => [element.getPostX(pin), element.getPostY(pin)]);
    const before = devices.map(pinPositions);
    api.compactComponentLeads!();
    api.ensureAnalyzed!();
    const input = api.getElements().find(element => element.getType() === 'LabeledNodeElm' && element.getLabelName() === 'in')!;
    return {
      before,
      after: devices.map(pinPositions),
      gateLengths: devices.map(element => Math.abs(element.getPostX(0) - element.getPostX(1))),
      gates: devices.map(element => element.getNodeId(0)),
      input: input.getNodeId(0),
      repeatedCompaction: api.compactComponentLeads!(),
    };
  });
  expect(shortened.after).toEqual(shortened.before);
  expect(shortened.gateLengths).toEqual([32, 32]);
  expect(shortened.input).toBeGreaterThan(0);
  expect(shortened.gates).toEqual([shortened.input, shortened.input]);
  expect(shortened.repeatedCompaction).toBe(0);
  const before=await page.evaluate(()=>{const a=(window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1;return a.getElements().map(e=>Array.from({length:e.getPostCount()},(_,n)=>[e.getPostX(n),e.getPostY(n),e.getNodeId(n)]));});
  expect(await page.evaluate(()=>{const a=(window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1,e=a.getElements().find(e=>e.getType()==='LabeledNodeElm')!;return [e.setLabelStyle!('flag'),e.setLabelAngle!(270)];})).toEqual([null,null]);
  await page.evaluate(()=> (window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1.ensureAnalyzed?.());
  const after=await page.evaluate(()=>{const a=(window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1;return a.getElements().map(e=>Array.from({length:e.getPostCount()},(_,n)=>[e.getPostX(n),e.getPostY(n),e.getNodeId(n)]));});
  expect(after).toEqual(before);await page.waitForTimeout(150);await page.screenshot({path:'.tmp/native-annotations-mos-dark.png'});
});
