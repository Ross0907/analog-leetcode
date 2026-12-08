import { acquisitionSampleCapacity, MAX_ACQUISITION_SAMPLES } from './acquisition-limits';
import type { SimulationPayload } from './simulator-contract';

/** Public upstream JS API, plus the small native measurement extensions in patch-circuitjs-api.mjs. */
export interface CircuitJsElement {
  getType(): string;
  getInfo(): string[];
  getVoltage(post: number): number;
  getVoltageDiff(): number;
  getCurrent(): number;
  getPostCount(): number;
  getLabelName(): string;
  getPostX(post: number): number;
  getPostY(post: number): number;
  getNodeId(post: number): number;
  exportElement(): string;
  getEditableValue(): { name: string; text: string; value: number } | null;
  /** Applies the upstream numeric editor and returns a validation error, or null. */
  setEditableValue(text: string): string | null;
  getLabelStyle?(): 'plain' | 'flag' | null;
  setLabelStyle?(style: 'plain' | 'flag'): string | null;
  getLabelAngle?(): number | null;
  setLabelAngle?(degrees: number): string | null;
  getBusWidth?(): number;
  /** The actual native wire polyline, from post0 to post1; null for non-wires. */
  getWirePath?(): { x: number; y: number }[] | null;
}

export type CircuitJsHit = { element: CircuitJsElement; post: number; x: number; y: number; distance: number; wire: boolean; pathFraction: number | null };

export interface CircuitJsApi {
  addElement(nativeType: string): void;
  startWire(): void;
  cancelDrawing(): void;
  setTheme(theme: 'light' | 'dark'): void;
  getTheme(): 'light' | 'dark';
  dismissEditors?(): void;
  /** Canvas-local CSS coordinates; returns a real terminal or scalar wire attachment. */
  hitTest?(x: number, y: number): CircuitJsHit | null;
  /** Starts native globally connected label placement; returns validation error or null. */
  addNetLabel?(name: string, style: 'plain' | 'flag'): string | null;
  /** Resets native time/device history, retaining component identity and run/pause state. */
  resetSimulation?(): void;
  /** Allocate the current native graph without advancing simulation time. */
  ensureAnalyzed?(): string | null;
  /** Advance the existing native solver, yielding after this many steps or milliseconds. */
  stepSimulation?(maxSteps: number, budgetMs: number): number;
  getCircuitRevision?(): number;
  /** Starter initialization only: short native components joined by real WireElm leads. */
  compactComponentLeads?(): number;
  getElements(): CircuitJsElement[];
  getHoveredElement(): CircuitJsElement | null;
  getTime(): number;
  getTimeStep(): number;
  getMaxTimeStep(): number;
  setMaxTimeStep(value: number): void;
  getNodeVoltage(label: string): number;
  getStopMessage(): string | null;
  setSimRunning(running: boolean): void;
  isRunning(): boolean;
  exportCircuit(): string;
  importCircuit(text: string, subcircuitsOnly: boolean): void;
  screenX(x: number): number;
  screenY(y: number): number;
  /** Positive zooms in; negative zooms out through the upstream zoom command. */
  zoomCircuit(direction: number): void;
  getViewportTransform(): { scale: number; x: number; y: number };
  /** Multiply the canvas scale around a canvas-local point in CSS pixels. */
  zoomAt(factor: number, x: number, y: number): void;
  onanalyze?: (api: CircuitJsApi) => void;
  onupdate?: (api: CircuitJsApi) => void;
  ontimestep?: (api: CircuitJsApi) => void;
}

/** Observe the iframe's native paint completion and restore any previous observer on detach. */
export function observeCircuitJsPaint(api: CircuitJsApi, paint: () => void) {
  const previous = api.onupdate;
  const callback = (current: CircuitJsApi) => {
    previous?.(current);
    paint();
  };
  api.onupdate = callback;
  return () => {
    if (api.onupdate === callback) api.onupdate = previous;
  };
}

export type CircuitJsProbe = {
  id: string;
  name: string;
  kind: 'voltage' | 'current';
  element: CircuitJsElement;
  post: number;
  color: string;
  enabled: boolean;
  /** Actual attachment along the native wire path. */
  anchorFraction?: number;
  /** Independent probe grip position in CSS pixels. */
  markerOffset?: { x: number; y: number };
};

export const CIRCUITJS_PROBE_COLORS = ['#fbbf24', '#38bdf8', '#c084fc', '#34d399', '#fb7185', '#fb923c', '#a3e635', '#e879f9'];
export const MAX_CIRCUITJS_PROBES = 32;
export const MAX_CIRCUITJS_FILE_BYTES = 2_000_000;

export function circuitJsElementName(element: CircuitJsElement, index: number) {
  if (element.getType() === 'LabeledNodeElm') return element.getLabelName();
  return `${element.getType().replace(/Elm$/, '').replace(/([a-z])([A-Z])/g, '$1 $2')} ${index + 1}`;
}

export function supportsCircuitJsCurrent(element: CircuitJsElement) {
  return element.getPostCount() === 2 && (element.getBusWidth?.() ?? 1) === 1 && !['GraphicElm', 'ProbeElm'].includes(element.getType());
}

/** The native solver's node IDs, never geometric line crossings, define probe association. */
export function circuitJsNodeOptions(elements: CircuitJsElement[]) {
  const nodes = new Map<number, { id: number; name: string; element: CircuitJsElement; post: number }>();
  elements.forEach((element, index) => {
    for (let post = 0; post < element.getPostCount(); post++) {
      const id = element.getNodeId(post);
      if (id < 0) continue;
      const label = element.getType() === 'LabeledNodeElm' ? element.getLabelName() : null;
      if (!nodes.has(id) || label) nodes.set(id, { id, name: id === 0 ? 'Ground (0 V)' : label ?? `Node ${id} · ${circuitJsElementName(element, index)}, terminal ${post + 1}`, element, post });
    }
  });
  return [...nodes.values()].sort((a, b) => a.id - b.id);
}

export function validateCircuitJsText(text: string) {
  if (new TextEncoder().encode(text).byteLength > MAX_CIRCUITJS_FILE_BYTES) throw new Error('Circuit file exceeds the 2 MB limit.');
  if (!text.trimStart().startsWith('$ ') && !/^<cir(?:\s|>)/.test(text.trimStart())) throw new Error('Choose a CircuitJS circuit text or XML file exported through File → Export As Text. SPICE decks belong in SPICE analysis.');
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error('Circuit files must not contain document types or external entities.');
  if (text.split(/\r?\n/).length > 5_000 || text.includes('\0')) throw new Error('The circuit file is too large or contains invalid text.');
  if (text.trimStart().startsWith('<')) {
    const document = new DOMParser().parseFromString(text, 'application/xml');
    if (document.getElementsByTagName('parsererror').length || document.documentElement.tagName !== 'cir') {
      throw new Error('The XML file is incomplete or malformed. Choose a well-formed CircuitJS XML file.');
    }
  }
  return text;
}

export function readCircuitJsProbe(probe: CircuitJsProbe) {
  return probe.kind === 'current' ? probe.element.getCurrent() : probe.element.getVoltage(probe.post);
}

/** CircuitJS's own display flags: hide voltage/power coloring and current dots. */
export function neutralCircuitJsPresentation(text: string) {
  const displayFlags = (flags: number) => (flags | 4) & ~1 & ~8;
  if (text.trimStart().startsWith('$ ')) {
    return text.replace(/^(\s*\$\s+)(\d+)/, (_match, prefix: string, flags: string) => `${prefix}${displayFlags(Number(flags))}`);
  }
  const document = new DOMParser().parseFromString(text, 'application/xml');
  if (document.getElementsByTagName('parsererror').length || document.documentElement.tagName !== 'cir') throw new Error('Choose a valid CircuitJS circuit.');
  const flags = Number(document.documentElement.getAttribute('f') ?? 0);
  if (!Number.isSafeInteger(flags) || flags < 0) throw new Error('The circuit has invalid display options.');
  document.documentElement.setAttribute('f', String(displayFlags(flags)));
  return new XMLSerializer().serializeToString(document);
}

/** Captures actual accepted solver timesteps through CircuitJS's documented timestep callback. */
export type CircuitJsCaptureProgress = { samples: number; target: number; time: number; elapsedMs: number };
export function captureCircuitJs(api: CircuitJsApi, probes: CircuitJsProbe[], duration: number, requestedSamples: number, options: {
  onProgress?: (progress: CircuitJsCaptureProgress) => void;
  restart?: boolean;
  /** Advance real solver steps before recording; returned timestamps retain this offset. */
  settleDuration?: number;
} = {}) {
  const connectionError = api.ensureAnalyzed?.();
  if (connectionError) throw new Error('Fix the schematic before capturing: ' + connectionError);
  if (!(duration >= 1e-9 && duration <= 10) || !Number.isFinite(duration)) throw new Error('Capture duration must be between 1 ns and 10 seconds.');
  const settleDuration = options.settleDuration ?? 0;
  if (!Number.isFinite(settleDuration) || settleDuration < 0 || settleDuration + duration > 10) throw new Error('Capture and settling time together must be at most 10 seconds.');
  if (!Number.isInteger(requestedSamples) || requestedSamples < 128 || requestedSamples > MAX_ACQUISITION_SAMPLES) throw new Error(`Choose between 128 and ${MAX_ACQUISITION_SAMPLES.toLocaleString('en-US')} samples.`);
  const active = probes.filter((probe) => probe.enabled);
  if (!active.length || active.length > MAX_CIRCUITJS_PROBES) throw new Error('Enable between 1 and 32 probes before capturing.');
  const elements = api.getElements();
  if (active.some((probe) => !elements.includes(probe.element) || probe.post < 0 || probe.post >= probe.element.getPostCount())) throw new Error('A probed component was removed. Refresh the probe selection.');
  if (options.restart) {
    if (!api.resetSimulation) throw new Error('Reload the editor to enable capture from time zero.');
    api.setSimRunning(false);
    api.resetSimulation();
  }
  const revision = api.getCircuitRevision?.();
  const started = performance.now();
  const initialTime = api.getTime();
  const x: number[] = [];
  const values = active.map(() => [] as number[]);
  const maxPoints = acquisitionSampleCapacity(active.length);
  const effectiveTarget = Math.min(requestedSamples, maxPoints);
  const previousMaxStep = api.getMaxTimeStep();
  // The first reading is the first accepted step, not a synthesized t=0 point.
  const captureStep = duration / effectiveTarget;
  let pumpTimer: ReturnType<typeof setTimeout> | undefined;
  let lastProgress = -Infinity;
  let finished = false;
  let lastTime = 0;
  let resolve!: (payload: SimulationPayload) => void;
  let reject!: (error: Error) => void;
  const previousHook = api.ontimestep;
  const result = new Promise<SimulationPayload>((yes, no) => { resolve = yes; reject = no; });
  const timeout = setTimeout(() => fail(`Capture stopped after 60 seconds (${x.length.toLocaleString()} actual samples). Check the circuit for convergence problems or reduce its record depth.`), 60_000);
  function progress(force = false) {
    const elapsedMs = performance.now() - started;
    if (!force && elapsedMs - lastProgress < 100) return;
    lastProgress = elapsedMs;
    options.onProgress?.({ samples: x.length, target: effectiveTarget, time: lastTime, elapsedMs });
  }
  function cleanup() {
    finished = true;
    clearTimeout(timeout);
    clearTimeout(pumpTimer);
    if (api.ontimestep === hook) api.ontimestep = previousHook;
    if (api.getMaxTimeStep() === captureStep) api.setMaxTimeStep(previousMaxStep);
    api.setSimRunning(false);
    progress(true);
  }
  function fail(message: string) {
    if (finished) return;
    cleanup();
    reject(new Error(message));
  }
  function complete(capped = false) {
    if (finished) return;
    cleanup();
    resolve({ engine: 'circuitjs1', analysis: 'transient', xLabel: 'Time', xUnit: 's', yLabel: 'Probe readings', yUnit: 'V', x,
      traces: active.map((probe, index) => ({ id: probe.id, name: probe.name, values: values[index], unit: probe.kind === 'current' ? 'A' : 'V', quantity: probe.kind, color: probe.color, node: `CircuitJS node ${probe.element.getNodeId(probe.post)}` })),
      operatingPoint: active.map((probe, index) => ({ name: probe.name, value: values[index].at(-1) ?? 0, unit: probe.kind === 'current' ? 'A' : 'V' })),
      warnings: [
        ...(effectiveTarget < requestedSamples ? [`Record depth is ${effectiveTarget.toLocaleString()} samples per channel to fit the acquisition memory limit.`] : []),
        ...(capped ? ['Capture reached its adaptive-sample limit before the requested duration. Increase the sample interval.'] : []),
      ], runtimeMs: performance.now() - started });
  }
  api.setSimRunning(false);
  api.setMaxTimeStep(captureStep);
  function hook(current: CircuitJsApi) {
    if (finished) return;
    try {
      previousHook?.(current);
      if (revision !== undefined && current.getCircuitRevision?.() !== revision) return fail('Circuit changed during capture. Start a new capture of the edited circuit.');
      const time = current.getTime() - initialTime;
      if (time < 0 || time < lastTime) return fail('Circuit was reset during capture. Start a new capture.');
      lastTime = time;
      if (time <= settleDuration + (settleDuration ? captureStep * 1e-8 : 0)) return;
      if (x.length && time <= x[x.length - 1]) return;
      for (let index = 0; index < active.length; index++) {
        const value = readCircuitJsProbe(active[index]);
        if (!Number.isFinite(value)) return fail('The solver returned a non-finite voltage or current. Check the circuit.');
        values[index].push(value);
      }
      x.push(time);
      const stop = settleDuration + duration;
      if (time >= stop * (1 - 1e-10)) complete();
      // Phase at the settling boundary can leave the final timestamp up to
      // one planned sample earlier even when the full record was captured.
      else if (x.length >= maxPoints) complete(stop - time > captureStep);
    } catch (cause) { fail(cause instanceof Error ? cause.message : 'Capture failed.'); }
  }
  function pump() {
    if (finished) return;
    try {
      const stop = api.getStopMessage();
      if (stop) return fail(`Simulation stopped: ${stop}`);
      const currentElements = api.getElements();
      if ((revision !== undefined && api.getCircuitRevision?.() !== revision) || active.some((probe) => !currentElements.includes(probe.element))) return fail('Circuit changed during capture. Start a new capture of the edited circuit.');
      api.stepSimulation?.(2048, 8);
      progress();
    } catch (cause) { return fail(cause instanceof Error ? cause.message : 'Capture failed.'); }
    if (!finished) pumpTimer = setTimeout(pump, api.stepSimulation ? 0 : 100);
  }
  api.ontimestep = hook;
  api.setSimRunning(true);
  pumpTimer = setTimeout(pump, 0);
  return { result, cancel: (message = 'Capture cancelled.') => fail(message) };
}
