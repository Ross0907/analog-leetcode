import { expect,test } from '@playwright/test';
import { serveCircuitModule } from '../fixtures/browser-circuit-module';
import type {CircuitJsApi} from '../../lib/circuitjs';

test('Settings persist and plotted limits, X zoom and click reset agree',async({page})=>{
  await page.goto('/settings');await page.getByLabel('Fit key',{exact:true}).selectOption('q');await expect(page.getByRole('status')).toContainText('Saved');
  await page.reload();await expect(page.getByLabel('Fit key',{exact:true})).toHaveValue('q');
  await page.goto('/problems/rc-high-pass');
  await expect(page.getByRole('button',{name:'Run AC sweep',exact:true})).toBeEnabled({timeout:45000});
  await page.getByRole('button',{name:'Run AC sweep',exact:true}).click();
  const plot=page.getByRole('region',{name:'Bode magnitude',exact:true});await expect(plot).toBeVisible({timeout:45000});
  await plot.getByRole('textbox',{name:'X start',exact:true}).fill('100');await plot.getByRole('textbox',{name:'X end',exact:true}).fill('10k');
  await plot.getByRole('textbox',{name:'Y start',exact:true}).fill('-40');await plot.getByRole('textbox',{name:'Y end',exact:true}).fill('5');
  await plot.getByRole('button',{name:'Apply limits',exact:true}).click();
  await expect(plot).toHaveAttribute('data-x-min','100');await expect(plot).toHaveAttribute('data-x-max','10000');
  await expect(plot).toHaveAttribute('data-y-min','-40');await expect(plot).toHaveAttribute('data-y-max','5');
  const canvas=plot.locator('canvas');await canvas.click({position:{x:160,y:100}});
  await expect(plot).toHaveAttribute('data-x-min','10');await expect.poll(async()=>Number(await plot.getAttribute('data-x-max'))).toBeCloseTo(100000,5);
  const box=(await canvas.boundingBox())!;await page.mouse.move(box.x+100,box.y+80);await page.mouse.down();await page.mouse.move(box.x+box.width*.7,box.y+210,{steps:8});await page.mouse.up();
  expect(Number(await plot.getAttribute('data-x-max'))).toBeLessThan(100000);await canvas.press('q');await expect.poll(async()=>Number(await plot.getAttribute('data-x-max'))).toBeCloseTo(100000,5);
  await page.screenshot({path:test.info().outputPath('axis-controls.png')});
});

test('HDL shows real PWM comparator, multiplexer and bus routes',async({page})=>{
  test.setTimeout(150_000);
  await page.addInitScript(()=>localStorage.setItem('anacode-theme','dark'));
  await page.goto('/hdl/pwm-dac',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('button',{name:'Run',exact:true})).toBeEnabled({timeout:45000});
  const editor=page.getByRole('textbox',{name:'Design source',exact:true});
  await editor.fill(`
    module top_module(input [0:3] phase, input [7:4] duty, input hi, lo, output pwm, selected);
      wire less = phase < duty;
      assign pwm = less ? 1'b1 : 1'b0;
      assign selected = less ? hi : lo;
    endmodule
  `);
  await page.getByRole('tab',{name:'Schematic',exact:true}).click();
  const schematic=page.getByRole('region',{name:'Elaborated schematic',exact:true});
  await schematic.getByRole('button',{name:'Elaborate design',exact:true}).click();
  await expect(schematic.getByRole('status')).toContainText('Elaborated with Yosys',{timeout:60000});
  await expect(schematic.locator('.react-flow__node')).toHaveCount(8);
  await expect(schematic.locator('.react-flow__edge')).toHaveCount(7);
  const comparator=schematic.locator('[data-primitive="RTL_LT"]');
  await expect(comparator.locator('circle[data-geometry="body"]')).toHaveAttribute('r','20');
  const mux=schematic.locator('[data-primitive="RTL_MUX"]');
  await expect(mux.locator('[data-geometry="body"]')).toHaveAttribute('d','M0 -30L40 -15V15L0 30Z');
  await expect(mux.locator('[data-pin="in:S"]')).toHaveCount(1);
  await expect(schematic.locator('[data-symbol="input"]').filter({hasText:'phase[0:3]'}).locator('[data-geometry="body"]'))
    .toHaveAttribute('d','M0 -7H14L21 0L14 7H0Z');
  await expect(schematic.locator('[data-symbol="input"]').filter({hasText:'duty[7:4]'})).toHaveCount(1);
  await expect(schematic.locator('[data-symbol="constant"]')).toHaveCount(0);
  expect(await schematic.locator('.react-flow').evaluate(element=>getComputedStyle(element.parentElement!).backgroundColor)).toBe('rgb(33, 34, 43)');
  await expect(schematic.getByRole('navigation',{name:'Schematic hierarchy'})).toContainText('top_module');
  const phaseWire=schematic.getByLabel('phase[0:3], 4 bits',{exact:true}).locator('path.react-flow__edge-path');
  const phaseOffset=await phaseWire.evaluate((wire:SVGPathElement)=>{
    const flow=wire.closest('.react-flow')!;
    const lead=flow.querySelector<SVGPathElement>('[data-symbol="input"] [data-pin="out:phase"]')!;
    const wireStart=wire.getPointAtLength(0).matrixTransform(wire.getScreenCTM()!);
    const leadEnd=lead.getPointAtLength(lead.getTotalLength()).matrixTransform(lead.getScreenCTM()!);
    return Math.hypot(wireStart.x-leadEnd.x,wireStart.y-leadEnd.y);
  });
  expect(phaseOffset).toBeLessThan(3);
  const wirePoint=await phaseWire.evaluate((element:SVGPathElement)=>{
    const point=element.getPointAtLength(element.getTotalLength()*.24).matrixTransform(element.getScreenCTM()!);
    return {x:point.x,y:point.y};
  });
  await page.mouse.click(wirePoint.x,wirePoint.y);
  await expect(schematic.locator('[aria-live="polite"]')).toContainText('phase[0:3]');
  await page.screenshot({path:test.info().outputPath('elaborated-pwm.png')});
});

test('HDL follows instance paths through real parameterized nested modules',async({page})=>{
  test.setTimeout(150_000);
  await page.goto('/hdl/pwm-dac',{waitUntil:'domcontentloaded'});
  await expect(page.getByRole('button',{name:'Run',exact:true})).toBeEnabled({timeout:45000});
  await page.getByRole('textbox',{name:'Design source',exact:true}).fill(`
    module logic_core(input a,b, output y);
      wire parity = a ^ b;
      wire both = a & b;
      assign y = ~parity | both;
    endmodule
    module stage #(parameter B=2) (input [B-1:0] a, output y);
      logic_core gate_unit(a[0], a[1], y);
    endmodule
    module top_module(input [3:0] a, input clk, rst_n, output reg [3:0] y);
      wire left, right;
      stage #(.B(2)) left_stage(a[1:0], left);
      stage #(.B(2)) right_stage(a[3:2], right);
      always @(posedge clk or negedge rst_n)
        if (!rst_n) y <= 4'b0;
        else y <= {a[3:1], left | right};
    endmodule
  `);
  await page.getByRole('tab',{name:'Schematic',exact:true}).click();
  const schematic=page.getByRole('region',{name:'Elaborated schematic',exact:true});
  const hierarchy=schematic.getByRole('navigation',{name:'Schematic hierarchy'});
  await schematic.getByRole('button',{name:'Elaborate design',exact:true}).click();
  await expect(schematic.getByRole('status')).toContainText('Elaborated with Yosys',{timeout:60000});
  const register=schematic.locator('[data-primitive="RTL_REG_ASYNC"]');
  await expect(register.locator('rect[data-geometry="body"]')).toHaveAttribute('width','60');
  await expect(register.locator('[data-register-plate]')).toHaveCount(3);
  await expect(register.locator('[data-pin="in:ARST"] + circle')).toHaveAttribute('r','3');
  await expect(register).toContainText('CLR');
  await expect(schematic.locator('[data-symbol="or"]')).toBeVisible();
  await expect(schematic.locator('[data-symbol="module"]')).toHaveCount(2);
  await expect(schematic.locator('[data-net-junction]')).toHaveCount(0);
  await schematic.getByRole('button',{name:'Open instance right_stage'}).click();
  await expect(hierarchy.locator('[aria-current]')).toHaveText('right_stage');
  await schematic.getByRole('combobox',{name:'Open schematic instance'}).selectOption('gate_unit');
  await expect(hierarchy.locator('[aria-current]')).toHaveText('gate_unit');
  await expect(schematic.locator('[data-symbol="xor"]')).toBeVisible();
  await expect(schematic.locator('[data-symbol="and"]')).toBeVisible();
  await expect(schematic.locator('[data-net-junction]')).toHaveCount(2);
  const bubble=schematic.locator('[data-symbol="not"] circle[data-inversion]');
  await expect(bubble).toHaveAttribute('r','4');
  await expect(bubble).toBeVisible();
  const bypass=schematic.getByLabel('both, 1 bit',{exact:true}).locator('path.react-flow__edge-path');
  await expect.poll(()=>bypass.evaluate((wire:SVGPathElement)=>{
    const obstacle=wire.closest('.react-flow')?.querySelector('[data-symbol="not"]')?.getBoundingClientRect();
    const transform=wire.getScreenCTM();
    const length=wire.getTotalLength();
    if (!obstacle || !transform || length === 0) return null;
    return Array.from({length:101},(_,index)=>wire.getPointAtLength(length*index/100).matrixTransform(transform))
      .some(({x,y})=>x>obstacle.left+2 && x<obstacle.right-2 && y>obstacle.top+2 && y<obstacle.bottom-2);
  })).toBe(false);
  const proportions=async()=>bubble.evaluate(element=>{
    const {width,height}=element.getBoundingClientRect();
    return {width,ratio:width/height};
  });
  const fit=await proportions();
  expect(fit.ratio).toBeCloseTo(1,2);
  await schematic.locator('.react-flow__controls-zoomin').click();
  await expect.poll(async()=>(await proportions()).width).toBeGreaterThan(fit.width);
  expect((await proportions()).ratio).toBeCloseTo(1,2);
  await page.screenshot({path:test.info().outputPath('elaborated-nested-gates.png')});
  await hierarchy.getByRole('button',{name:'right_stage',exact:true}).click();
  await expect(hierarchy.locator('[aria-current]')).toHaveText('right_stage');
  await hierarchy.getByRole('button',{name:'top_module',exact:true}).click();
  await schematic.getByRole('button',{name:'Open instance left_stage'}).click();
  await expect(hierarchy.locator('[aria-current]')).toHaveText('left_stage');
});

test('every high-pass output wire resolves to the same canonical SPICE net',async({page})=>{
  const modulePath = await serveCircuitModule(page, 'circuitjs-analysis');
  await page.goto('/problems/rc-high-pass');await expect(page.getByRole('button',{name:'Run AC sweep',exact:true})).toBeEnabled({timeout:45000});
  const frame=page.frameLocator('iframe[title="CircuitJS schematic editor"]');
  const result=await frame.locator('canvas').first().evaluate(async(_canvas, modulePath)=>{
    const api=(window as unknown as {CircuitJS1:CircuitJsApi}).CircuitJS1;api.ensureAnalyzed?.();
    const {circuitJsAnalysis}=await import(modulePath);
    const compiled=circuitJsAnalysis(api,{type:'ac-sweep',startHz:10,stopHz:100000});
    const out=api.getElements().find(e=>e.getType()==='LabeledNodeElm'&&e.getLabelName()==='out')!.getNodeId(0);
    return compiled.voltageBindings.filter((b:{element:ReturnType<CircuitJsApi['getElements']>[number];post:number})=>b.element.getNodeId(b.post)===out).map((b:{expression:string})=>b.expression);
  }, modulePath);
  expect(result.length).toBeGreaterThan(2);expect(new Set(result)).toEqual(new Set(['V(out)']));
});


test('HDL defaults to area zoom, a plain click fits and the top ruler moves the cursor',async({page})=>{
  await page.goto('/hdl/viewer/index.html');
  await page.evaluate(()=>window.postMessage({type:'anacode-vcd',vcd:'$timescale 1 ns $end\n$scope module tb $end\n$var wire 1 ! a $end\n$upscope $end\n$enddefinitions $end\n#0\n0!\n#50\n1!\n#100\n'},location.origin));
  const timeline=page.getByLabel('Digital waveform timeline'); await expect(timeline).toHaveAttribute('data-viewer-ready','true');
  const box=(await timeline.boundingBox())!,side=await timeline.evaluate(node=>parseFloat(getComputedStyle(node).getPropertyValue('--signal-width'))),width=box.width-side;
  const span=async()=>Number(await timeline.getAttribute('data-view-end-seconds'))-Number(await timeline.getAttribute('data-view-start-seconds'));
  await page.mouse.move(box.x+side+width*.2,box.y+55);await page.mouse.down();await page.mouse.move(box.x+side+width*.6,box.y+55,{steps:8});await page.mouse.up();
  expect(await span()).toBeLessThan(60e-9);
  await timeline.click({position:{x:side+width*.8,y:55}});await expect.poll(span).toBeCloseTo(100e-9,14);
  await page.mouse.move(box.x+side+width*.7,box.y+12);
  await expect.poll(async()=>Number(await page.getByLabel('Waveform cursor time',{exact:true}).getAttribute('data-time-seconds'))).toBeCloseTo(70e-9,9);
});
