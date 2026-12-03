import test from 'node:test';
import assert from 'node:assert/strict';
import { captureCircuitJs, type CircuitJsApi, type CircuitJsElement, type CircuitJsProbe } from '../lib/circuitjs';

function simulator(stepFraction = 1) {
  let time = 0, maxStep = 1e-6, running = false, revision = 1, steps = 0;
  const element = { getPostCount: () => 2, getVoltage: () => Math.sin(time * 1000), getCurrent: () => time / 1000, getNodeId: () => 1 } as unknown as CircuitJsElement;
  const api = {
    getElements: () => [element], getTime: () => time, getMaxTimeStep: () => maxStep,
    resetSimulation: () => { time = 0; },
    setMaxTimeStep: (step: number) => { maxStep = step; }, getCircuitRevision: () => revision,
    setSimRunning: (value: boolean) => { running = value; }, isRunning: () => running, getStopMessage: () => null,
    stepSimulation: (limit: number) => { let count = 0; while (running && count < limit) { time += maxStep * stepFraction; steps++; count++; api.ontimestep?.(api as unknown as CircuitJsApi); } return count; },
    ontimestep: undefined as CircuitJsApi['ontimestep'],
  };
  const probe: CircuitJsProbe = { id: 'v1', name: 'Out', kind: 'voltage', element, post: 0, color: '#000', enabled: true };
  return { api: api as unknown as CircuitJsApi, probe, edit: () => revision++, steps: () => steps };
}

test('262,144 capture keeps all accepted native batch samples and yields progress', async () => {
  const { api, probe, steps } = simulator(1 - 1e-6);
  const progress: number[] = [];
  const payload = await captureCircuitJs(api, [probe], 0.001, 262144, { onProgress: (state) => progress.push(state.samples) }).result;
  assert.equal(payload.x.length, steps());
  assert.equal(payload.x.length, 262144);
  assert.ok(.001 - payload.x.at(-1)! < .001 / 262144);
  assert.deepEqual(payload.warnings, []);
  assert.equal(payload.traces[0].values.length, payload.x.length);
  for (let index = 0; index < payload.x.length; index++) assert.equal(payload.traces[0].values[index], Math.sin(payload.x[index] * 1000));
  assert.equal(progress.at(-1), payload.x.length);
  assert.equal(api.getMaxTimeStep(), 1e-6);
  assert.equal(api.isRunning(), false);
});

test('adaptive timesteps retain the full duration beyond twice the requested sample count', async () => {
  const { api, probe, steps } = simulator(0.125);
  const payload = await captureCircuitJs(api, [probe], .001, 128, { restart: true }).result;
  assert.equal(payload.x.length, steps());
  assert.ok(payload.x.length >= 1024);
  assert.ok(payload.x.at(-1)! >= .001 - 1e-12);
  payload.x.forEach((time, index) => assert.equal(payload.traces[0].values[index], Math.sin(time * 1000)));
  assert.deepEqual(payload.warnings, []);
});

test('many probes reduce effective depth before stepping instead of silently shortening duration', async () => {
  const {api,probe}=simulator();
  const probes=Array.from({length:32},(_,index)=>({...probe,id:'v'+index}));
  const payload=await captureCircuitJs(api,probes,.001,262144,{restart:true}).result;
  assert.equal(payload.traces.length,32);
  assert.equal(payload.x.length,Math.floor(2097152/33));
  assert.ok(payload.x.at(-1)!>=.001-1e-12);
  assert.equal(payload.warnings.length,1);
  assert.match(payload.warnings[0],/memory limit/);
});

test('capture cancels between bounded batches and restores its own hook', async () => {
  const { api, probe } = simulator();
  const capture = captureCircuitJs(api, [probe], 1, 65536);
  capture.cancel();
  await assert.rejects(capture.result, /cancelled/);
  assert.equal(api.ontimestep, undefined);
  assert.equal(api.getMaxTimeStep(), 1e-6);
});

test('same-object graph edit invalidates capture before stale readings', async () => {
  const { api, probe, edit, steps } = simulator();
  const capture = captureCircuitJs(api, [probe], 1, 65536);
  edit();
  await assert.rejects(capture.result, /Circuit changed/);
  assert.equal(steps(), 0);
});

test('capture preserves user timestep edits and reports native convergence stops', async () => {
  const { api, probe } = simulator();
  const capture = captureCircuitJs(api, [probe], 1, 65536);
  api.setMaxTimeStep(0.2);
  api.getStopMessage = () => 'Singular matrix';
  await assert.rejects(capture.result, /Singular matrix/);
  assert.equal(api.getMaxTimeStep(), 0.2);
});

test('restart captures begin at time zero without replacing probe elements', async () => {
  const { api, probe } = simulator();
  await captureCircuitJs(api, [probe], .001, 128).result;
  assert.ok(api.getTime() >= .001);
  const restarted = await captureCircuitJs(api, [probe], .001, 128, { restart: true }).result;
  assert.equal(api.getElements()[0], probe.element);
  assert.ok(api.getTime() < .00101);
  restarted.x.forEach((time, index) => assert.equal(restarted.traces[0].values[index], Math.sin(time * 1000)));
});

test('a native reset during a record rejects mixed histories even when capture began at zero', async () => {
  const { api, probe } = simulator();
  const capture = captureCircuitJs(api, [probe], .01, 128, { restart: true });
  api.stepSimulation!(10, 8);
  api.resetSimulation!();
  api.stepSimulation!(1, 8);
  await assert.rejects(capture.result, /reset during capture/);
});

test('settling advances real steps without consuming record depth or shifting recorded values', async () => {
  const { api, probe, steps } = simulator();
  const result = await captureCircuitJs(api, [probe], .001, 1024, { restart: true, settleDuration: .004 }).result;
  assert.equal(result.x.length, 1024);
  assert.equal(steps(), 5120);
  assert.ok(result.x[0] > .004 && result.x.at(-1)! <= .005 + 1e-12);
  result.x.forEach((time, index) => assert.equal(result.traces[0].values[index], Math.sin(time * 1000)));
  assert.equal(api.getMaxTimeStep(), 1e-6);
  assert.throws(() => captureCircuitJs(api, [probe], 1, 1024, { settleDuration: 10 }), /at most 10/);
  assert.throws(() => captureCircuitJs(api, [probe], 1, 1024, { settleDuration: NaN }), /settling/);
});

test('a reset during settling also rejects the mixed simulation history', async () => {
  const { api, probe } = simulator();
  const capture = captureCircuitJs(api, [probe], .01, 128, { restart: true, settleDuration: 1 });
  api.stepSimulation!(10, 8); api.resetSimulation!(); api.stepSimulation!(1, 8);
  await assert.rejects(capture.result, /reset during capture/);
});
