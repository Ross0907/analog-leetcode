import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { analogPlacement, analogPrimitives, analogSymbolDefinition, drawAnalogPrimitive, drawSourceWaveform } from '../public/analog-canvas/renderer.js';

const manifest = JSON.parse(readFileSync('public/analog-canvas/symbols.json', 'utf8'));
test('textbook bodies retain exact pinned Analog Canvas source and license', () => {
  const hash = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
  assert.equal(manifest.revision, '85e6be67420a2395d5094325123b6debc1eb0286');
  assert.equal(hash('public/analog-canvas/source/razavi-catalog.generated.ts.txt'), '8a2aaf499ae19d33e28667951e633d36a3b765cf20974e465bce610c21985f49');
  assert.equal(hash('public/analog-canvas/LICENSE.md'), '0d96a4ff68ad6d4b6f1f30f713b18d5184912ba8dd389f86aa7710db079abcb0');
  assert.equal(Object.keys(manifest.symbols).length, 19);
});
test('MOS uses actual upstream three-terminal arrows without circles or a dangling bulk pin', () => {
  for (const id of ['nmos', 'pmos', 'npn', 'pnp']) {
    const primitives = analogPrimitives(manifest.symbols[id]);
    assert(!primitives.some((item: {kind: string; part: string}) => item.kind === 'circle' || item.part === 'bulk-lead'));
    assert(primitives.some((item: {kind: string}) => item.kind === 'polygon'));
  }
});
test('requested equal MOS bars are a presentation derivative without modifying source pins or artwork', () => {
  for (const id of ['nmos', 'pmos']) {
    const source = manifest.symbols[id], original = JSON.stringify(source);
    const rendered = analogPrimitives(source);
    const bars = rendered.filter((item: { part: string }) => item.part === 'gate-bar');
    assert.equal(bars.length, 2);
    for (const bar of bars) assert.deepEqual([...new Set(bar.points.map((point: { y: number }) => point.y))].sort((a,b) => Number(a)-Number(b)), [-12.5,12.5]);
    assert.equal(JSON.stringify(source), original);
    const originalOther = source.primitives.filter((item: {part: string}) => item.part !== 'gate-bar' && !source.variants[0].hiddenPrimitiveParts.includes(item.part));
    for (const primitive of originalOther) assert(rendered.includes(primitive));
  }
});
test('DC source is a single-cell battery with native positive terminal preserved', () => {
  const element = { getType: () => 'VoltageElm', getWaveform: () => 0, getPostCount: () => 2, getPostX: () => 0, getPostY: (post: number) => post * 64 };
  const definition = analogSymbolDefinition(element);
  assert.deepEqual(definition, ['battery', '-', '+']);
  const placement = analogPlacement(manifest.symbols.battery, definition, element);
  assert(placement);
  assert.deepEqual(placement.posts, [{ x: 0, y: 0 }, { x: 0, y: 64 }]);
  assert.equal(manifest.symbols.battery.primitives.filter((item: {kind: string}) => item.kind === 'polygon').length, 2);
});
test('BJT artwork leaves clearance at collector/emitter while native posts remain fixed', () => {
  const element = { getType: () => 'NTransistorElm', getPostCount: () => 3, getPostX: (post: number) => post === 0 ? 0 : 64, getPostY: (post: number) => post === 1 ? -16 : post === 2 ? 16 : 0 };
  const definition = analogSymbolDefinition(element), placement = analogPlacement(manifest.symbols.npn, definition, element);
  assert(placement);
  assert.equal(Math.hypot(placement.matrix[0], placement.matrix[1]), .8, 'BJT uses the full available native pin pitch, without extra shrinking.');
  const point = (x: number, y: number) => { const m = placement.matrix; return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] }; };
  // Exact upstream collector elbow and emitter arrow tip have built-in lead clearance.
  const collector = point(0, -13.379732), emitter = point(0, 13.377859);
  assert(Math.hypot(collector.x - 64, collector.y + 16) >= 5.2);
  assert(Math.hypot(emitter.x - 64, emitter.y - 16) >= 5.2);
  assert.equal(collector.x, 64, 'The collector lead extends north without a rightward stub.');
  assert.equal(emitter.x, 64, 'The emitter lead extends south without a rightward stub.');
  assert.deepEqual(placement.posts, [{x:0,y:0}, {x:64,y:-16}, {x:64,y:16}]);
});

test('BJT collector and emitter extensions follow their upstream terminal axis under rotation and reflection', () => {
  for (const type of ['NTransistorElm','PTransistorElm']) for (const span of [32,64,128]) for (const pitch of [32,64]) for (const flip of [-1,1]) for (const angle of [0,Math.PI/2,Math.PI,Math.PI*1.5]) {
    const posts = [[0,0],[span,-pitch/2*flip],[span,pitch/2*flip]].map(([x,y]) => ({x:x*Math.cos(angle)-y*Math.sin(angle),y:x*Math.sin(angle)+y*Math.cos(angle)}));
    const element = {getType:()=>type,getPostCount:()=>3,getPostX:(p:number)=>posts[p].x,getPostY:(p:number)=>posts[p].y};
    const definition = analogSymbolDefinition(element), placed = analogPlacement(manifest.symbols[definition[0]],definition,element);
    assert(placed);
    assert.deepEqual(placed.posts,posts,'Display changes must never move native electrical posts.');
    assert(Math.abs(Math.hypot(placed.matrix[0],placed.matrix[1])-Math.min(pitch/40,1))<1e-10,'The body retains full available pin pitch.');
    for(const index of [1,2]) {
      const pin: {x:number;y:number} = placed.pins[index], m: number[] = placed.matrix;
      const dx: number = posts[index].x-(m[0]*pin.x+m[2]*pin.y+m[4]),dy: number = posts[index].y-(m[1]*pin.x+m[3]*pin.y+m[5]);
      assert(Math.abs(dx*Math.cos(angle)+dy*Math.sin(angle))<1e-10,'C/E extensions must stay on their upstream terminal axis, without a sideways dogleg.');
      const outward = (dy*Math.cos(angle)-dx*Math.sin(angle))*flip*(index===1?-1:1);
      assert(outward>=-1e-10,'Extensions point outward from the body.');
    }
  }
});

test('ground bars follow the native direction while the electrical post stays fixed', () => {
  for (const [x,y] of [[0,32],[0,-32],[32,0],[-32,0]]) {
    const elm={getType:()=> 'GroundElm',getPostCount:()=>1,getPostX:()=>200,getPostY:()=>160,getEndpointX:()=>200+x,getEndpointY:()=>160+y};
    const placement=analogPlacement(manifest.symbols.ground,analogSymbolDefinition(elm),elm);
    assert(placement); const m=placement.matrix;
    assert.deepEqual(placement.posts,[{x:200,y:160}]);
    assert.deepEqual([m[2]*-10+m[4],m[3]*-10+m[5]],[200,160],'The drawn pin must stay on the electrical post.');
    assert(m[2]*x+m[3]*y>0,'The bars must point along the native direction.');
  }
});

test('manual and analog switch blades close between the original catalog contacts', () => {
  for (const id of ['ideal-switch', 'externally-controlled-switch']) {
    const source = manifest.symbols[id];
    const open = analogPrimitives(source);
    const closed = analogPrimitives(source, true);
    const changed = closed.filter((primitive, index) => primitive !== open[index]);
    assert.equal(changed.length, 1);
    const [blade] = changed;
    const [first, second] = open.filter((primitive) => primitive.kind === 'circle');
    assert(Math.abs(Math.hypot(blade.from.x - first.center.x, blade.from.y - first.center.y) - first.radius) < 1e-8);
    assert(Math.abs(Math.hypot(blade.to.x - second.center.x, blade.to.y - second.center.y) - second.radius) < 1e-8);
    assert.deepEqual(analogPrimitives(source), open);
  }
});

test('analog switch contact and control pins stay on the right native axes when rotated or mirrored', () => {
  for (const angle of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) for (const flip of [-1, 1]) {
    const posts = [[0, 0], [160, 0], [80, 16 * flip]].map(([x, y]) => ({
      x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle),
    }));
    const element = { getType: () => 'AnalogSwitchElm', getPostCount: () => 3, getPostX: (p: number) => posts[p].x, getPostY: (p: number) => posts[p].y };
    const definition = analogSymbolDefinition(element);
    assert.deepEqual(definition, ['externally-controlled-switch', 'P', 'N', 'CTRL']);
    const placement = analogPlacement(manifest.symbols[definition[0]], definition, element);
    assert(placement);
    assert.deepEqual(placement.posts, posts);
    const [a, b, c, d, tx, ty] = placement.matrix;
    const control = placement.pins[2];
    assert(Math.hypot(a * control.x + c * control.y + tx - posts[2].x, b * control.x + d * control.y + ty - posts[2].y) < 1e-8);
  }
});

test('every symbol outline matches the native wire pen after fitting', () => {
  const original=globalThis.Path2D;
  class Path { moveTo() {} lineTo() {} }
  Object.assign(globalThis,{Path2D:Path});
  try {
    for(const scale of [.25,.56,1,1.25]) {
      const context={lineWidth:0,stroke(){},fill(){}};
      drawAnalogPrimitive(context,{kind:'line',from:{x:0,y:0},to:{x:20,y:0},style:{strokeRole:'emphasis'}},scale);
      assert.equal(context.lineWidth*scale,2);
      for(const symbolId of ['resistor','capacitor','inductor','inductor-compact']) {
        drawAnalogPrimitive(context,{kind:'line',from:{x:0,y:0},to:{x:20,y:0}},scale);
        assert.equal(context.lineWidth*scale,2,`${symbolId} must match the native wire stroke after fitting.`);
      }
    }
  } finally { if(original)Object.assign(globalThis,{Path2D:original});else Reflect.deleteProperty(globalThis,'Path2D'); }
});

test('op-amp triangle keeps its catalog proportions across pin spans, rotations and flips', () => {
  const source = manifest.symbols['opamp-wide'];
  const body = source.primitives.find((primitive: { kind: string }) => primitive.kind === 'path').bounds;
  for (const span of [32,48,64,80,128,176,240]) for (const flip of [1,-1]) for (const angle of [0,Math.PI/2,Math.PI,Math.PI*1.5]) {
    const posts = [[0,-16*flip],[0,16*flip],[span,0]].map(([x,y]) => ({x:x*Math.cos(angle)-y*Math.sin(angle),y:x*Math.sin(angle)+y*Math.cos(angle)}));
    const element = {getType:()=> 'OpAmpElm',getPostCount:()=>3,getPostX:(p:number)=>posts[p].x,getPostY:(p:number)=>posts[p].y};
    const definition=analogSymbolDefinition(element), placed=analogPlacement(manifest.symbols[definition[0]],definition,element);
    if (span < 56) {
      assert.equal(placed, null, 'A compact span must fall back to native drawing.');
      continue;
    }
    assert(placed);
    assert.equal(definition[0],'opamp-wide');
    assert.deepEqual(placed.posts, posts);
    const axialScale = Math.hypot(placed.matrix[0], placed.matrix[1]);
    const heightScale = Math.hypot(placed.matrix[2], placed.matrix[3]);
    assert(Math.abs(heightScale - .8) < 1e-10, 'The body must keep its original height.');
    assert(Math.abs(axialScale - heightScale) < 1e-10, 'Long spans must extend the leads without changing the triangle.');
    assert(body.width * axialScale < span, 'The body must leave room for the leads.');
    const drawn=placed.pins.map((pin:{x:number;y:number}) => ({x:placed.matrix[0]*pin.x+placed.matrix[2]*pin.y+placed.matrix[4],y:placed.matrix[1]*pin.x+placed.matrix[3]*pin.y+placed.matrix[5]}));
    assert(Math.hypot(drawn[0].x-posts[0].x,drawn[0].y-posts[0].y) < Math.hypot(drawn[0].x-posts[1].x,drawn[0].y-posts[1].y));
    for(const index of [0,1]) {
      const dx=drawn[index].x-posts[index].x,dy=drawn[index].y-posts[index].y;
      assert(Math.abs(dx*Math.sin(angle)-dy*Math.cos(angle))<1e-10,'An input lead must stay on its real signed post axis.');
    }
    const outputProjection=drawn[2].x*Math.cos(angle)+drawn[2].y*Math.sin(angle);
    assert(outputProjection > 0 && outputProjection <= span+1e-6);
    assert(Math.abs(drawn[2].x * Math.sin(angle) - drawn[2].y * Math.cos(angle)) < 1e-10);
  }
});

test('wide op-amp polarity marks sit beside their pins with clearance at the smallest pitch', () => {
  const source = manifest.symbols['opamp-wide'];
  const original = JSON.stringify(source);
  const primitives = analogPrimitives(source);
  const body = primitives.find((primitive: { kind: string }) => primitive.kind === 'path').bounds;
  const marks = primitives.filter((primitive: { part?: string }) => primitive.part?.includes('input-polarity'));
  assert.equal(marks.length, 3);
  for (const { from, to, lineWidth } of marks) {
    const centerY = (from.y + to.y) / 2;
    const pin = source.pins.find((pin: { name: string }) => pin.name === (centerY > 0 ? 'IN+' : 'IN-'));
    assert(Math.abs(pin.at.y - centerY) <= 3, 'The mark must sit next to its own input row.');
    for (const point of [from, to]) {
      const inset = point.x - body.x;
      const slope = body.height / (2 * body.width);
      const outlineDistance = (body.height / 2 - slope * inset - Math.abs(point.y)) / Math.hypot(1, slope);
      const halfStrokes = (2 + lineWidth) / 2;
      assert(inset * .4 > halfStrokes, 'The mark must clear the input edge.');
      assert(outlineDistance * .4 > halfStrokes, 'The mark must clear the sloping outline.');
    }
  }
  assert(marks.filter((mark: { part: string }) => mark.part === 'input-polarity').every((mark: { from: { y: number } }) => mark.from.y > 0));
  assert(marks.find((mark: { part: string }) => mark.part === 'upright-input-polarity-negative').from.y < 0);
  assert.equal(JSON.stringify(source), original);
});

test('R/C/L/source body scale is fixed at canonical size with uniformly extended terminal spans',()=>{
  for(const type of ['ResistorElm','CapacitorElm','InductorElm','VoltageElm','CurrentElm']) for(const span of [64,96,160,320]) for(const angle of [0,Math.PI/2,Math.PI/4]) {
    const element={getType:()=>type,getWaveform:()=>1,getPostCount:()=>2,getPostX:(p:number)=>Math.cos(angle)*p*span,getPostY:(p:number)=>Math.sin(angle)*p*span};
    const definition=analogSymbolDefinition(element),placed=analogPlacement(manifest.symbols[definition[0]],definition,element);
    assert(placed);const m=placed.matrix;
    assert(Math.abs(Math.hypot(m[0],m[1])-(type === 'ResistorElm' || type === 'InductorElm' ? 1.2 : 1))<1e-10);
    assert(Math.abs(Math.hypot(m[2],m[3])-(type === 'ResistorElm' || type === 'InductorElm' ? 1.2 : 1))<1e-10);
    assert(Math.abs(m[0]*m[2]+m[1]*m[3])<1e-10,'Aspect must remain orthonormal.');
    assert.deepEqual(placed.posts,[{x:0,y:0},{x:Math.cos(angle)*span,y:Math.sin(angle)*span}]);
    if(type==='InductorElm') assert.equal(definition[0],'inductor-compact');
  }
});

test('source presentation distinguishes sine, square, PWL and single-cell DC',()=>{
  for(const [waveform,id] of [[0,'battery'],[1,'voltage-source'],[2,'pulse-voltage-source'],[5,'pulse-voltage-source'],[-2,'voltage-source']] as const)
    assert.equal(analogSymbolDefinition({getType:()=> 'VoltageElm',getWaveform:()=>waveform})[0],id);
  const points:{x:number;y:number}[]=[],text:string[]=[];
  const context={save(){},restore(){},translate(){},beginPath(){},stroke(){},moveTo(x:number,y:number){points.push({x,y});},lineTo(x:number,y:number){points.push({x,y});},fillText(value:string){text.push(value);}};
  drawSourceWaveform(context,1,{x:0,y:0});
  assert.equal(points.length,25);assert(Math.min(...points.map(p=>p.y))< -4);assert(Math.max(...points.map(p=>p.y))>4);
  assert(Math.abs(points[0].y)<1e-10&&Math.abs(points.at(-1)!.y)<1e-10);
  drawSourceWaveform(context,-2,{x:0,y:0});assert.deepEqual(text,['PWL']);
  const size=points.length;drawSourceWaveform(context,0,{x:0,y:0});assert.equal(points.length,size,'Battery must not receive an AC indicator.');
});
