import type { SimulationPayload } from './simulator-contract';
import { crossings, interpolateWaveform, type WaveformPoint } from './waveform-analysis';

export type DesignCheck = {
  id: string; label: string; node: string; analysis: 'dc' | 'transient' | 'ac' | 'dc-sweep';
  kind: 'sample' | 'mean' | 'peak-to-peak' | 'absolute-peak' | 'rise-time' | 'ac-cutoff' | 'ac-peaking' | 'ac-quality-factor' | 'trip-point' | 'noise-margin-low' | 'noise-margin-high';
  at?: number; from?: number; to?: number;
  min: number; max: number; unit: string; scale?: number;
  subtractNode?: string;
  levels?: readonly [number, number];
};
export type DesignCheckResult = { id: string; label: string; passed: boolean; measured: number | null; unit: string; message: string };
const key = (name: string) => name.toLowerCase().replace(/^v\((.*)\)$/, '$1');

function onlyCrossing(points: readonly WaveformPoint[], threshold: number, edge: 'rising' | 'falling', message: string) {
  const measured = crossings(points, threshold, edge);
  if (measured.length !== 1) throw Error(message);
  return measured[0]!;
}

function measureAcFilter(check: DesignCheck, points: WaveformPoint[], result: SimulationPayload) {
  const logPoints = points.map(({ x, y }) => ({ x: Math.log(x), y: 20 * Math.log10(y) }));
  const reference = logPoints[0]!.y;
  if (!Number.isFinite(reference)) throw Error('The sweep has no measurable reference gain.');
  if (check.kind === 'ac-peaking') return logPoints.reduce((peak, point) => Math.max(peak, point.y), reference) - reference;
  if (check.kind === 'ac-cutoff') return Math.exp(onlyCrossing(logPoints, reference - 20 * Math.log10(Math.SQRT2), 'falling', 'The sweep must show a single −3 dB downward crossing.'));
  const phase = result.traces.find(trace => trace.quantity === 'phase' && key(trace.node ?? trace.name) === key(check.node));
  if (!phase) throw Error(`The sweep needs an output phase trace for ${check.node}.`);
  const phasePoints = result.x.map((x, index) => ({ x: Math.log(x), y: phase.values[index]! }));
  const atNaturalFrequency = onlyCrossing(phasePoints, -90, 'falling', 'The second-order low-pass sweep must cross −90° once.');
  const naturalMagnitude = interpolateWaveform(logPoints, atNaturalFrequency);
  if (naturalMagnitude === null) throw Error('The sweep must cover the natural frequency.');
  // A unity-gain two-pole low-pass has |H(jω₀)| / |H(0)| = Q at −90°.
  return 10 ** ((naturalMagnitude - reference) / 20);
}

function measureInverter(check: DesignCheck, points: WaveformPoint[]) {
  if (check.kind === 'trip-point') {
    return onlyCrossing(points.map(({ x, y }) => ({ x, y: y - x })), 0, 'falling', 'The transfer curve must cross Vin = Vout once.');
  }
  const slopes = points.slice(1, -1).map(({ x }, index) => {
    const left = points[index]!;
    const right = points[index + 2]!;
    return { x, y: (right.y - left.y) / (right.x - left.x) };
  });
  const vil = onlyCrossing(slopes, -1, 'falling', 'The transfer curve must show one slope = −1 entry.');
  const vih = onlyCrossing(slopes, -1, 'rising', 'The transfer curve must show one slope = −1 exit.');
  if (vih <= vil) throw Error('The transfer curve must contain a continuous switching transition.');
  return check.kind === 'noise-margin-low' ? vil - points.at(-1)!.y : points[0]!.y - vih;
}

/** Local learning feedback only: never used as authenticated/authoritative grading. */
export function evaluateDesignChecks(checks: readonly DesignCheck[], result: SimulationPayload): DesignCheckResult[] {
  return checks.map(check => {
    const base = { id: check.id, label: check.label, unit: check.unit };
    try {
      if (result.analysis !== check.analysis) throw Error(`Run ${check.analysis === 'dc' ? 'operating-point' : check.analysis} analysis for this check.`);
      let measured: number;
      if (check.analysis === 'dc') {
        const read = (node: string) => {
          const point = result.operatingPoint.find(point => key(point.name) === key(node));
          if (!point) throw Error(`Probe ${node} and run again.`);
          return point.value;
        };
        measured = read(check.node) - (check.subtractNode ? read(check.subtractNode) : 0);
      } else {
        const quantity = check.analysis === 'ac' ? 'magnitude' : /^i\(/i.test(check.node) ? 'current' : 'voltage';
        const trace = result.traces.find(trace => key(trace.node ?? trace.name) === key(check.node) && trace.quantity === quantity);
        if (!trace || !result.x.length) throw Error(`Probe ${check.node} and run again.`);
        const values = trace.values.map(value => check.analysis === 'ac' && trace.unit === 'dB' ? 10 ** (value / 20) : value);
        const sample = (at: number) => {
          const last = result.x[result.x.length - 1];
          const rounding = Math.max(Math.abs(result.x[0]), Math.abs(last), Number.MIN_VALUE) * 1e-12;
          if (at < result.x[0] - rounding || at > last + rounding) throw Error('Extend the analysis to cover the measurement interval.');
          if (at >= last - rounding) return values[values.length - 1];
          const next = result.x.findIndex(value => value >= at);
          if (next <= 0 || result.x[next] === at) return values[Math.max(next, 0)];
          const fraction = (at - result.x[next - 1]) / (result.x[next] - result.x[next - 1]);
          return values[next - 1] + fraction * (values[next] - values[next - 1]);
        };
        if (check.kind === 'sample') measured = sample(check.at ?? result.x[result.x.length - 1]);
        else {
          const from = check.from ?? result.x[0], to = check.to ?? result.x[result.x.length - 1];
          if (to <= from) throw Error('Invalid measurement interval.');
          const points = [{ x: from, y: sample(from) }, ...result.x.flatMap((x, index) => x > from && x < to ? [{ x, y: values[index] }] : []), { x: to, y: sample(to) }];
          if (check.kind === 'ac-cutoff' || check.kind === 'ac-peaking' || check.kind === 'ac-quality-factor') {
            measured = measureAcFilter(check, points, result);
          } else if (check.kind === 'trip-point' || check.kind === 'noise-margin-low' || check.kind === 'noise-margin-high') {
            measured = measureInverter(check, points);
          } else if (check.kind === 'rise-time') {
            const [low, high] = check.levels ?? [];
            if (low === undefined || high === undefined || high <= low) throw Error('The rise-time thresholds are invalid.');
            const lowTime = crossings(points, low, 'rising')[0];
            const highTime = crossings(points, high, 'rising').find(time => lowTime !== undefined && time > lowTime);
            if (lowTime === undefined || highTime === undefined) throw Error(`No charging edge crossed both ${low} V and ${high} V in the test window.`);
            measured = highTime - lowTime;
          } else if (check.kind === 'absolute-peak') {
            measured = points.reduce((peak, point) => Math.max(peak, Math.abs(point.y)), 0);
          } else if (check.kind === 'peak-to-peak') {
            const extrema = points.reduce((range, point) => ({ min: Math.min(range.min, point.y), max: Math.max(range.max, point.y) }), { min: Infinity, max: -Infinity });
            measured = extrema.max - extrema.min;
          }
          else measured = points.slice(1).reduce((area, point, index) => area + (point.x - points[index].x) * (point.y + points[index].y) / 2, 0) / (to - from);
        }
      }
      measured *= check.scale ?? 1;
      if (!Number.isFinite(measured)) throw Error('The solver did not produce a finite measurement.');
      const passed = measured >= check.min && measured <= check.max;
      const unit = check.unit ? ` ${check.unit}` : '';
      return { ...base, measured, passed, message: `${Number(measured.toPrecision(5))}${unit} · target ${Number(check.min.toPrecision(5))}–${Number(check.max.toPrecision(5))}${unit}` };
    } catch (error) { return { ...base, measured: null, passed: false, message: error instanceof Error ? error.message : 'Measurement unavailable.' }; }
  });
}
