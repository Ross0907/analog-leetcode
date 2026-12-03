import { inspectFftSampling, maximumFftDepth, prepareFftRecord } from './fft-sampling';
import { computeSpectrum, FFT_WINDOW_COEFFICIENTS, measureWaveform, type Spectrum, type WindowFunction } from './waveform-analysis';
import type { Trace } from './simulator-contract';

const relativePeakFloor = 1e-4;

/** Plan capture bandwidth separately from the display crop. */
function acquisitionSampleRate(spectrum: Spectrum, repetition: number | null) {
  if (spectrum.displayPeakFrequency === null) return 0;
  // A short, non-periodic preview cannot establish a narrower safe band.
  if (repetition === null) return spectrum.sampleRate;
  const largest = spectrum.amplitudes[Math.round(spectrum.displayPeakFrequency / spectrum.binWidth)]!;
  const binPower = (i: number) => spectrum.amplitudes[i]! ** 2 * (i === spectrum.amplitudes.length - 1 ? 2 : 1);
  let power = 0;
  for (let i = 1; i < spectrum.amplitudes.length; i++) power += binPower(i);
  let tail = 0;
  for (let i = spectrum.amplitudes.length - 1; i > 0; i--) {
    tail += binPower(i);
    if (spectrum.amplitudes[i]! >= largest * relativePeakFloor || tail >= power * 1e-6) {
      const band = Math.max(repetition * 3, spectrum.frequencies[i]! * 2, spectrum.binWidth * 8);
      return Math.min(spectrum.sampleRate, band * 16);
    }
  }
  return spectrum.sampleRate;
}

/** One bounded acquisition, planned from the measured band rather than repeated doubling. */
export function automaticFftCapture(time: number[], traces: Trace[], maximumDuration = 10) {
  const sampling = inspectFftSampling(time);
  if (sampling.supportedLength < 64 || !traces.length) return null;
  const record = prepareFftRecord(time, sampling.supportedLength);
  const spectra = traces.map(trace => computeSpectrum(time, trace.values, {
    length: sampling.supportedLength, window: 'blackman-harris', removeDc: true, record,
  }));
  if (spectra.every(spectrum => spectrum.displayPeakFrequency === null)) return null;
  // Startup can spoil the first crossing interval even when the later signal
  // repeats. Use a measured steady tail to plan settling and whole periods.
  const tailStart = Math.floor(time.length / 4);
  const repetitions = spectra.map((s, index) => {
    const frequency = s.periodicFrequency ?? measureWaveform(time.slice(tailStart).map((x, i) => ({ x, y: traces[index].values[tailStart + i] }))).frequency;
    return frequency && frequency > 0 ? frequency : null;
  });
  const frequencies = repetitions.filter((frequency): frequency is number => frequency !== null);
  const fundamental = frequencies.length ? Math.min(...frequencies) : null;
  const sampleRate = Math.max(...spectra.map((spectrum, index) => acquisitionSampleRate(spectrum, repetitions[index])));
  const fftLength = maximumFftDepth(traces.length);
  // Use the additional depth to sample a useful window at a higher rate.
  // Extending the window at the previous rate would leave Nyquist unchanged.
  const bandwidthDepth = Math.min(fftLength, 131_072);
  const settleDuration = Math.min(2, maximumDuration / 4, fundamental ? Math.max(sampling.duration, 20 / fundamental) : 0);
  const limit = Math.min(maximumDuration - settleDuration, bandwidthDepth / sampleRate);
  const recordDuration = fundamental && limit * fundamental >= 2 ? Math.floor(limit * fundamental) / fundamental : limit;
  if (!(recordDuration > 0)) return null;
  return {
    minimumSamples: fftLength, fftLength, recordDuration, settleDuration,
    reason: `Automatic high-quality FFT: ${fftLength.toLocaleString()} measured samples over ${recordDuration.toPrecision(4)} s, after ${settleDuration.toPrecision(3)} s settling.`,
  };
}

/** Magnitude of a periodic cosine window at a fractional bin offset. */
function windowResponse(bin: number, length: number, coefficients: readonly number[]) {
  const spacing = Math.abs(bin);
  if (Number.isInteger(spacing)) return spacing === 0 ? 1 : (coefficients[spacing] ?? 0) / (2 * coefficients[0]!);
  // The shifted finite geometric series share their numerator. Summing the
  // cotangents before taking magnitude retains the window's sidelobe cancellation.
  const cot = (offset: number) => 1 / Math.tan(Math.PI * offset / length);
  let real = coefficients[0]!, imaginary = real * cot(spacing);
  for (let i = 1; i < coefficients.length; i++) {
    const weight = coefficients[i]! * (i % 2 ? -1 : 1);
    real += weight;
    imaginary += weight * (cot(spacing - i) + cot(spacing + i)) / 2;
  }
  return Math.abs(Math.sin(Math.PI * spacing)) * Math.hypot(real, imaginary) / (length * coefficients[0]!);
}

export function detectSpectrumPeaks(frequencies: number[], amplitudes: number[], maximum = 8, window: WindowFunction = 'rectangular') {
  const coefficients = FFT_WINDOW_COEFFICIENTS[window];
  const length = (amplitudes.length - 1) * 2;
  const independentOfDc = (i: number) => amplitudes[i]! > (amplitudes[0] ?? 0) * windowResponse(i, length, coefficients) * 2.01;
  let largest = 0;
  for (let i = 1; i < amplitudes.length; i++) if (independentOfDc(i)) largest = Math.max(largest, amplitudes[i]!);
  if (!(largest > 1e-12) || maximum < 1) return [];
  const candidates: { index: number; frequency: number; amplitude: number; decibels: number }[] = [];
  // DC is excluded, but a real peak at Nyquist is still measurable.
  for (let i = 1; i < amplitudes.length; i++) {
    if (amplitudes[i]! > Math.max(1e-12, largest * relativePeakFloor) && independentOfDc(i) && (i === 1 || amplitudes[i]! > amplitudes[i - 1]!) && (i === amplitudes.length - 1 || amplitudes[i]! >= amplitudes[i + 1]!)) {
      candidates.push({ index: i, frequency: frequencies[i], amplitude: amplitudes[i], decibels: 20 * Math.log10(amplitudes[i]) });
    }
  }
  const selected: { peak: typeof candidates[number]; coherent: boolean }[] = [];
  const nearestBinRatio = windowResponse(1, length, coefficients);
  for (const peak of candidates.sort((a, b) => b.amplitude - a.amplitude)) {
    const separate = selected.every(other => {
      const distance = Math.abs(other.peak.index - peak.index);
      if (distance < coefficients.length) return false;
      if (other.coherent) return true;
      const reflected = Math.min(other.peak.index + peak.index, length - other.peak.index - peak.index);
      const skirt = Math.max(...[-.5, -.25, 0, .25, .5].map(offset => (
        (windowResponse(distance + offset, length, coefficients) + windowResponse(reflected + offset, length, coefficients))
        / windowResponse(offset, length, coefficients)
      )));
      return peak.amplitude > other.peak.amplitude * skirt * 1.1;
    });
    if (separate) {
      const coherent = peak.index === length / 2 || (peak.index > coefficients.length && [peak.index - 1, peak.index + 1].every(i => Math.abs(amplitudes[i]! / peak.amplitude - nearestBinRatio) < .005));
      selected.push({ peak, coherent });
    }
    if (selected.length >= maximum) break;
  }
  return selected.map(({ peak }) => peak);
}
