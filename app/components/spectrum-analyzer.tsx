"use client";

import { detectSpectrumPeaks } from '../../lib/fft-quality';
import { useId, useMemo, useState } from 'react';
import type { Trace } from '../../lib/simulator-contract';
import { computeSpectrum, computeSpectrumDetail, spectrumSignalStop, centeredSpectrumSpan, type WindowFunction } from '../../lib/waveform-analysis';
import { fftCaptureRequest, fftResolutionRequest, fftLongRecordRequest, FFT_SAMPLE_OPTIONS, inspectFftSampling, maximumFftDepth, prepareFftRecord } from '../../lib/fft-sampling';
import { formatEngineering } from '../../lib/engineering';
import { BrowserOscilloscope } from './browser-oscilloscope';
import { useInstrumentPanel, useTraceSelection, type CaptureRequest } from './instrument-state';
import styles from './spectrum-analyzer.module.css';

const PEAK_VIEW_DYNAMIC_RANGE_DB = 120;
const LOW_SIDELOBE_PEAK_VIEW_RANGE_DB = 80;
const FOCUSED_PEAK_HEADROOM_DB = 18;

function spectrumDisplay(
  x: readonly number[], values: readonly number[], detail: NonNullable<ReturnType<typeof computeSpectrumDetail>>, db: boolean,
) {
  const denseValues = db ? detail.decibels : detail.amplitudes;
  const displayX: number[] = [];
  const displayValues: number[] = [];
  const tolerance = detail.stepHz * 1e-6;
  let bin = 0;
  let dense = 0;
  while (bin < x.length || dense < detail.frequencies.length) {
    const rawFrequency = x[bin] ?? Infinity;
    const detailFrequency = detail.frequencies[dense] ?? Infinity;
    if (rawFrequency <= detailFrequency + tolerance) {
      displayX.push(rawFrequency);
      displayValues.push(values[bin++]);
      if (Math.abs(rawFrequency - detailFrequency) <= tolerance) dense++;
    } else {
      displayX.push(detailFrequency);
      displayValues.push(denseValues[dense++]);
    }
  }
  return { x: displayX, values: displayValues };
}

export function SpectrumAnalyzer({ time, traces, onRequestCapture, length: controlledLength, onLengthChange, quality, onQualityChange, busy }: {
  quality?: 'auto'|'short'; onQualityChange?: (quality:'auto'|'short')=>void; busy?: boolean;
  time: number[]; traces: Trace[]; onRequestCapture?: (request: CaptureRequest) => void; length?: number; onLengthChange?: (length: number) => void;
}) {
  const id = useId(), panel = useInstrumentPanel('spectrum');
  const { selectedTraceId, selectTrace } = useTraceSelection();
  const [selectedId, setSelectedId] = useState('');
  const [localLength, setLocalLength] = useState<number | null>(null);
  const setLength = (value: number) => { setLocalLength(value); onLengthChange?.(value); };
  const [windowName, setWindowName] = useState<WindowFunction>('blackman-harris');
  const [showPeaks, setShowPeaks] = useState(true);
  const [removeDc, setRemoveDc] = useState(true), [logFrequency, setLogFrequency] = useState(false), [db, setDb] = useState(true);
  const [start, setStart] = useState(0), [stop, setStop] = useState(0);
  const [marker, setMarker] = useState<{ frequency: number; centerPeak: boolean } | null>(null);
  const [autoVersion, setAutoVersion] = useState(0);
  const [frequencyRange, setFrequencyRange] = useState<'signal' | 'full' | 'peak' | 'custom'>('full');
  const [tradeBandwidth, setTradeBandwidth] = useState(true);
  const [requestedDuration, setRequestedDuration] = useState<number | null>(null), [settleDuration, setSettleDuration] = useState(0);
  const signalRange = frequencyRange === 'signal';
  const samplingResult = useMemo(() => { try { return { sampling: inspectFftSampling(time), error: null }; } catch (cause) { return { sampling: null, error: cause instanceof Error ? cause.message : 'Invalid sample times.' }; } }, [time]);
  const sampling = samplingResult.sampling;
  const maxDepth = maximumFftDepth(traces.length);
  const supportedLength = Math.min(maxDepth, sampling?.supportedLength ?? 0);
  const length = controlledLength ?? localLength ?? (supportedLength || 1024);
  const usedLength = Math.min(length, supportedLength);
  const request = sampling && usedLength < length ? fftCaptureRequest(sampling, length, traces.length) : null;
  const recordResult = useMemo(() => {
    try {
      return { record: usedLength >= 64 ? prepareFftRecord(time, usedLength) : null, error: null };
    } catch (cause) {
      return { record: null, error: cause instanceof Error ? cause.message : 'Invalid FFT record.' };
    }
  }, [time, usedLength]);
  const { record, error: recordError } = recordResult;
  const results = useMemo(() => traces.map(trace => {
    if (!record) return { trace, spectrum: null, error: recordError };
    try { return { trace, spectrum: computeSpectrum(time, trace.values, { length: usedLength, window: windowName, removeDc, record }), error: null }; }
    catch (cause) { return { trace, spectrum: null, error: cause instanceof Error ? cause.message : 'Spectrum could not be calculated.' }; }
  }), [traces, time, usedLength, windowName, removeDc, record, recordError]);
  const signalStop = useMemo(() => spectrumSignalStop(results.flatMap(result => result.spectrum ? [result.spectrum] : [])), [results]);
  const hasCenteredPeak = (result: (typeof results)[number]) => result.spectrum && centeredSpectrumSpan(result.spectrum, logFrequency);
  const peakTrace = results.find(result => result.spectrum?.periodicFrequency != null && hasCenteredPeak(result))
    ?? results.find(hasCenteredPeak);
  const focused = results.find(result => result.trace.id === selectedTraceId)
    ?? results.find(result => result.trace.id === selectedId)
    ?? peakTrace ?? results.find(result => result.spectrum) ?? results[0];
  const spectrum = focused?.spectrum, trace = focused?.trace;
  const measuredPeaks = useMemo(() => spectrum ? detectSpectrumPeaks(spectrum.frequencies, spectrum.amplitudes, 8, windowName) : [], [spectrum, windowName]);
  const peaks = showPeaks ? measuredPeaks : [];
  const automaticPeak = measuredPeaks[0]?.frequency ?? (removeDc ? spectrum?.displayPeakFrequency ?? null : null);
  const requestedPeak = marker?.centerPeak ? measuredPeaks.find(peak => peak.frequency === marker.frequency)?.frequency : undefined;
  const centeredPeak = requestedPeak ?? automaticPeak;
  const centeredSpan = spectrum ? centeredSpectrumSpan(spectrum, logFrequency, centeredPeak) : null;
  const detailStart = frequencyRange === 'peak' ? centeredSpan?.start : undefined;
  const detailStop = frequencyRange === 'peak' ? centeredSpan?.stop : undefined;
  const peakDetail = useMemo(() => {
    if (!trace || !spectrum || !record || detailStart === undefined || detailStop === undefined) return null;
    try {
      return computeSpectrumDetail(time, trace.values, { length: usedLength, window: windowName, removeDc, record }, { start: detailStart, stop: detailStop });
    } catch {
      return null;
    }
  }, [time, trace, spectrum, record, usedLength, windowName, removeDc, detailStart, detailStop]);
  const markerFrequency = marker?.frequency ?? automaticPeak ?? 0;
  const visibleStart = frequencyRange === 'peak' ? centeredSpan?.start ?? 0 : start;
  const visibleStop = frequencyRange === 'peak' ? centeredSpan?.stop ?? signalStop ?? 0 : signalRange ? signalStop ?? 0 : stop;
  const desiredDuration = requestedDuration ?? (spectrum ? Math.min(10 - settleDuration, Math.max(8 / spectrum.binWidth, (spectrum.periodicFrequency ? 40 : 128) / (spectrum.periodicFrequency ?? spectrum.displayPeakFrequency ?? spectrum.binWidth))) : 0);
  const longerRequest = spectrum ? (tradeBandwidth ? fftLongRecordRequest(1 / spectrum.binWidth, desiredDuration, settleDuration, traces.length) : fftResolutionRequest(spectrum.sampleRate, spectrum.length, desiredDuration, settleDuration, traces.length)) : null;
  const plots = useMemo(() => {
    const valid = results.filter(result => result.spectrum !== null);
    return [...new Set(valid.map(result => db ? 'dB' : result.trace.unit))].map(unit => {
      const group = valid.filter(result => (db ? 'dB' : result.trace.unit) === unit), first = group[0]!.spectrum!;
      const indices = first.frequencies.flatMap((frequency, i) => (!logFrequency || frequency > 0) ? [i] : []);
      return { unit, x: indices.map(i => first.frequencies[i]!), traces: group.map(({ trace, spectrum }) => ({ ...trace, sourceId: trace.id, id: 'spectrum:' + trace.id, values: indices.map(i => (db ? spectrum!.decibels : spectrum!.amplitudes)[i]!), unit })) };
    });
  }, [results, logFrequency, db]);
  const focusedPlot = plots.find(plot => plot.traces.some(candidate => candidate.sourceId === trace?.id));
  const focusedPlotTrace = focusedPlot?.traces.find(candidate => candidate.sourceId === trace?.id);
  const displayX = focusedPlot?.x;
  const displayValues = focusedPlotTrace?.values;
  const focusedDisplay = useMemo(() => displayX && displayValues && peakDetail
    ? spectrumDisplay(displayX, displayValues, peakDetail, db) : undefined,
  [displayX, displayValues, peakDetail, db]);
  const focusedDisplayTraces = useMemo(() => focusedPlot && focusedDisplay
    ? focusedPlot.traces.map(candidate => candidate === focusedPlotTrace ? { ...candidate, display: focusedDisplay } : candidate)
    : undefined,
  [focusedPlot, focusedPlotTrace, focusedDisplay]);
  const maximumAutoYSpan = useMemo(() => {
    const frequency = centeredPeak ?? spectrum?.displayPeakFrequency;
    if (!db || !spectrum || frequency == null || detailStart === undefined || detailStop === undefined) return undefined;
    const viewRange = windowName === 'blackman-harris' ? LOW_SIDELOBE_PEAK_VIEW_RANGE_DB : PEAK_VIEW_DYNAMIC_RANGE_DB;
    const selectedPeakDb = spectrum.decibels[Math.round(frequency / spectrum.binWidth)];
    if (!Number.isFinite(selectedPeakDb)) return viewRange;
    const weakestPeakDb = measuredPeaks.reduce((lowest, peak) => (
      peak.frequency >= detailStart && peak.frequency <= detailStop ? Math.min(lowest, peak.decibels) : lowest
    ), selectedPeakDb);
    let visibleMaximum = selectedPeakDb;
    for (const { spectrum: candidate } of results) {
      if (!candidate) continue;
      const first = Math.ceil(detailStart / candidate.binWidth);
      const last = Math.min(candidate.decibels.length - 1, Math.floor(detailStop / candidate.binWidth));
      for (let index = first; index <= last; index++) visibleMaximum = Math.max(visibleMaximum, candidate.decibels[index]);
    }
    if (peakDetail) for (const value of peakDetail.decibels) visibleMaximum = Math.max(visibleMaximum, value);
    return Math.max(viewRange, visibleMaximum - weakestPeakDb + FOCUSED_PEAK_HEADROOM_DB);
  }, [centeredPeak, db, detailStart, detailStop, measuredPeaks, peakDetail, results, spectrum, windowName]);
  const customSpanIsInvalid = frequencyRange === 'custom' && plots.some(plot => {
    const first = plot.x.findIndex(frequency => frequency >= visibleStart);
    const second = plot.x[first + 1];
    return first < 0 || second === undefined || (visibleStop > 0 && second > visibleStop);
  });
  const visiblePlots = customSpanIsInvalid ? [] : plots.filter(plot => plot.x.length >= 2);
  const frequencyStop = visibleStop > 0 ? visibleStop : plots[0]?.x.at(-1) ?? 0;
  const initialXRange = useMemo(() => [visibleStart, frequencyStop] as const, [visibleStart, frequencyStop]);
  const markerTraceId = trace ? 'spectrum:' + trace.id : undefined;
  const plotMarkers = useMemo(() => markerTraceId && showPeaks ? measuredPeaks.map((peak, index) => ({
    x: peak.frequency, y: db ? peak.decibels : peak.amplitude,
    label: `P${index + 1} ${formatEngineering(peak.frequency, 'Hz')}`, traceId: markerTraceId,
  })) : undefined, [db, markerTraceId, measuredPeaks, showPeaks]);
  const markerIndex = spectrum ? Math.max(0, Math.min(spectrum.frequencies.length - 1, Math.round(markerFrequency / spectrum.binWidth))) : 0;
  const display = (value: number | null | undefined, unit: string) => value === null || value === undefined ? 'Unavailable' : formatEngineering(value, unit);
  const fullSpectrum = () => {
    setStart(0);
    setStop(0);
    setFrequencyRange('full');
    setAutoVersion(version => version + 1);
  };
  const autoSet = () => {
    setLength(supportedLength || 64);
    if (focused && !hasCenteredPeak(focused)) {
      setSelectedId('');
      selectTrace(null);
    }
    setMarker(null);
    fullSpectrum();
  };
  const zoomToPeak = (frequency: number) => {
    if (!spectrum) return;
    setMarker({ frequency, centerPeak: true });
    if (centeredSpectrumSpan(spectrum, logFrequency, frequency)) setFrequencyRange('peak');
    else {
      const span = 16 * spectrum.binWidth;
      setStart(Math.max(logFrequency ? spectrum.binWidth : 0, frequency - span));
      setStop(Math.min(spectrum.sampleRate / 2, frequency + span));
      setFrequencyRange('custom');
    }
    setAutoVersion(version => version + 1);
  };

  return <section className={styles.panel} aria-label="Spectrum analyzer" hidden={panel.hidden} data-instrument-maximized={panel.maximized} data-fft-requested={length} data-fft-used={usedLength} data-record-start={spectrum?.recordStart} data-record-end={spectrum?.recordEnd} data-sample-rate={spectrum?.sampleRate} data-bin-width={spectrum?.binWidth} data-detail-step={peakDetail?.stepHz}>
    <div className={styles.heading}><strong>Spectrum analyzer</strong>{spectrum && <span>{spectrum.length.toLocaleString()} FFT samples per trace</span>}{!visiblePlots.length && <button type="button" onClick={autoSet}>Auto set</button>}</div>
    <div className={styles.controls}>
      <label htmlFor={id + '-channel'}>Channel<select id={id + '-channel'} value={trace?.id ?? ''} onChange={event => { setSelectedId(event.target.value); selectTrace(event.target.value); }}>{traces.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}</select></label>
      <label htmlFor={id + '-length'}>FFT samples<select id={id + '-length'} value={length} onChange={event => setLength(Number(event.target.value))}>{FFT_SAMPLE_OPTIONS.map(value => <option key={value} value={value} disabled={value > maxDepth}>{value.toLocaleString('en-US')}</option>)}</select></label>
      <label htmlFor={id + '-window'}>Window<select id={id + '-window'} value={windowName} onChange={event => setWindowName(event.target.value as WindowFunction)}><option value="rectangular">Rectangular</option><option value="hann">Hann</option><option value="hamming">Hamming</option><option value="blackman">Blackman</option><option value="blackman-harris">Blackman–Harris (low sidelobes)</option></select></label>
      <label className={styles.toggle}><input type="checkbox" checked={removeDc} onChange={event => setRemoveDc(event.target.checked)}/> Remove DC</label>
      <label className={styles.toggle}><input type="checkbox" checked={logFrequency} onChange={event => setLogFrequency(event.target.checked)}/> Log frequency</label>
      <label className={styles.toggle}><input type="checkbox" checked={db} onChange={event => setDb(event.target.checked)}/> Magnitude in dB</label>
      <label>Frequency range<select aria-label="Spectrum frequency range" value={frequencyRange} onChange={event => { const mode = event.target.value as typeof frequencyRange; setFrequencyRange(mode); setStart(mode === 'custom' ? visibleStart : 0); setStop(mode === 'custom' ? visibleStop : 0); }}><option value="signal">Fit signal band</option><option value="peak" disabled={!centeredSpan}>Center selected peak</option><option value="full">Full Nyquist range</option><option value="custom">Custom span</option></select></label>
      <label htmlFor={id + '-start'}>Start / Hz<input id={id + '-start'} type="number" min="0" value={Number(visibleStart.toPrecision(12))} onChange={event => { setFrequencyRange('custom'); setStop(visibleStop); setStart(Math.max(0, Number(event.target.value))); }}/></label>
      <label htmlFor={id + '-stop'}>Stop / Hz (0 = full)<input id={id + '-stop'} type="number" min="0" value={Number(visibleStop.toPrecision(12))} onChange={event => { setFrequencyRange('custom'); setStart(visibleStart); setStop(Math.max(0, Number(event.target.value))); }}/></label>
    </div>
    {onQualityChange && <div className={styles.controls}><label>Capture quality<select aria-label="FFT capture quality" disabled={busy} value={quality??'auto'} onChange={event=>onQualityChange(event.target.value as 'auto'|'short')}><option value="auto">Automatic · maximum depth</option><option value="short">Short · fast preview</option></select></label>{busy && <span role="status">Acquiring the FFT record…</span>}</div>}
    <label className={styles.toggle}><input type="checkbox" checked={showPeaks} onChange={event=>setShowPeaks(event.target.checked)}/> Detect and label peaks</label>
    {peaks.length>0 && <div className={styles.controls} aria-label="Detected FFT peaks">{peaks.map((peak,index)=><button key={peak.index} type="button" onClick={() => zoomToPeak(peak.frequency)} title="Zoom to this measured peak">P{index+1}: {display(peak.frequency,'Hz')} · {display(db?peak.decibels:peak.amplitude,db?'dB':trace?.unit??'V')}</button>)}</div>}
    {samplingResult.error && <p role="alert" className={styles.note}>{samplingResult.error}</p>}
    {sampling && usedLength < length && !busy && <div className={styles.captureNotice} role="status">
      <p>Requested {length.toLocaleString()} FFT samples. {usedLength ? `This record supports ${usedLength.toLocaleString()} samples per trace.` : 'A minimum of 64 supported samples is required.'}</p>
      {request && onRequestCapture ? <button type="button" onClick={() => onRequestCapture(request)}>Capture more samples for {length.toLocaleString()}-point FFT</button> : <p>{length > maxDepth ? `The active probes support up to ${maxDepth.toLocaleString()} FFT samples per trace. Reduce enabled probes for a deeper FFT.` : 'Capture a deeper record at a smaller sample interval.'}</p>}
    </div>}
    {results.map(result => result.error && <p key={result.trace.id} role="status" className={styles.note}>{result.trace.name}: {result.error}</p>)}
    {signalRange && signalStop !== null && <p className={styles.note}>Signal band through {formatEngineering(signalStop, 'Hz')}, covering at least 99.9% of non-DC spectral power.</p>}
    {frequencyRange === 'peak' && <p className={styles.note}>{centeredSpan ? "Centered on the selected channel's measured peak." : 'Showing the available band. Centering requires a peak inside the band.'} {peakDetail && <>Plot detail spacing is {formatEngineering(peakDetail.stepHz, 'Hz')}. Markers and measurements use the original FFT bins.</>}</p>}
    {spectrum && spectrum.periodicFrequency === null && <p className={styles.note}>This record does not establish a repeating waveform. Steps and settling responses have a broad spectrum; use a longer measured record to resolve repetitions. Increasing sample count alone cannot narrow these peaks.</p>}
    {spectrum && <div className={styles.recordSummary} aria-label="FFT record summary"><strong>{formatEngineering(1 / spectrum.binWidth, 's')} FFT window · {formatEngineering(spectrum.binWidth, 'Hz')} per bin</strong><span>Record interval {formatEngineering(spectrum.recordStart, 's')} → {formatEngineering(spectrum.recordEnd, 's')} · {spectrum.length.toLocaleString()} samples · {formatEngineering(spectrum.sampleRate, 'Hz')} sample rate</span></div>}
    {quality !== 'auto' && spectrum && longerRequest && onRequestCapture && (spectrum.displayPeakFrequency ?? 0) / spectrum.binWidth < 16 && <div className={styles.captureNotice}><strong>Short record: this peak is not well resolved.</strong><p>Capture {formatEngineering(longerRequest.recordDuration, 's')} with {longerRequest.fftLength.toLocaleString()} measured samples for {formatEngineering(1/longerRequest.recordDuration, 'Hz')} bins. New Nyquist: {formatEngineering(longerRequest.fftLength/longerRequest.recordDuration/2, 'Hz')}. Settling can be set below.</p><button type="button" onClick={()=>{setLength(longerRequest.fftLength);onRequestCapture(longerRequest);}}>Resolve spectrum with a longer capture</button></div>}
    {customSpanIsInvalid && <p role="alert" className={styles.note}>Select a frequency span containing at least two bins.</p>}
    {visiblePlots.map(plot => <BrowserOscilloscope
      key={plot.unit}
      viewportRevision={autoVersion + ':' + frequencyRange}
      instrumentId={'spectrum:' + plot.unit}
      onAutoSet={autoSet}
      onFullSpectrum={fullSpectrum}
      initialXRange={initialXRange}
      maxAutoYSpan={maximumAutoYSpan}
      markers={plotMarkers}
      x={plot.x}
      traces={plot === focusedPlot ? focusedDisplayTraces ?? plot.traces : plot.traces}
      title={plots.length > 1 ? 'FFT spectrum · ' + plot.unit : 'FFT spectrum'}
      domain="frequency"
      xScale={logFrequency ? 'log' : 'linear'}
      xLabel="Frequency"
      xUnit="Hz"
      yLabel={db ? 'Magnitude (relative to 1 trace unit)' : 'Peak amplitude'}
      yUnit={plot.unit}
      height={300}
    />)}
    {spectrum && trace && <>
      <details className={styles.recordControls}><summary>Finer resolution &amp; settled capture</summary>
        <p>Frequency spacing is 1 / FFT window. More samples over the same duration increase bandwidth, not frequency resolution. A longer record narrows the peak; windowing and real startup transients can still produce skirts.</p>
        <label className={styles.toggle}><input type="checkbox" checked={tradeBandwidth} onChange={event=>setTradeBandwidth(event.target.checked)}/> Use maximum depth over a longer record (changes Nyquist bandwidth)</label>
        <div className={styles.controls}><label>Record length / s<input aria-label="FFT capture record length" type="number" min="0" max="10" step="any" value={Number(desiredDuration.toPrecision(12))} onChange={event => setRequestedDuration(Number(event.target.value))}/></label><label>Settle before record / s<input aria-label="FFT capture settling time" type="number" min="0" max="10" step="any" value={settleDuration} onChange={event => setSettleDuration(Number(event.target.value))}/></label><button type="button" disabled={!longerRequest || !onRequestCapture} onClick={() => { if (longerRequest && onRequestCapture) { setLength(longerRequest.fftLength); onRequestCapture(longerRequest); } }}>Capture longer FFT record</button></div>
        {longerRequest ? <p>Acquire {longerRequest.fftLength.toLocaleString()} real samples for approximately {formatEngineering(1 / desiredDuration, 'Hz')} bins. Nyquist {formatEngineering(longerRequest.fftLength / desiredDuration / 2, 'Hz')}. {onRequestCapture ? 'The circuit is simulated through the settling interval before recording.' : 'For a separate SPICE deck, edit its transient duration and start time, then run again.'}</p> : <p>Choose a longer window within 10 s including settling. This acquisition must preserve the current sample rate and fit the probe memory budget ({maxDepth.toLocaleString()} samples). At the limit, reduce the acquisition sample rate deliberately in capture settings to trade bandwidth for duration.</p>}
        <p>{spectrum.periodicFrequency === null ? 'No stable period is established in this record.' : `${formatEngineering(spectrum.periodicFrequency, 'Hz')} estimated repetition · ${(spectrum.periodicFrequency / spectrum.binWidth).toFixed(3)} cycles in this FFT window.`} {windowName === 'rectangular' ? 'Rectangular suppresses window spreading only for a settled signal with an integer number of cycles; otherwise leakage is real.' : `${windowName === 'hann' ? 'Hann' : windowName === 'hamming' ? 'Hamming' : windowName === 'blackman-harris' ? 'Blackman–Harris (four-term)' : 'Blackman'} reduces distant leakage by spreading each tone across neighboring bins. Use Rectangular only with a settled, coherent record.`} Peak detail changes the display spacing. Measurement resolution remains one original FFT bin.</p>
      </details>
      <div className={styles.controls}>
        <label htmlFor={id + '-marker'}>Marker / Hz<input id={id + '-marker'} type="number" min="0" max={spectrum.sampleRate / 2} step="any" value={Number(markerFrequency.toPrecision(12))} onChange={event => setMarker({ frequency: Math.max(0, Number(event.target.value)), centerPeak: false })}/></label>
        <output>Marker: {display(spectrum.frequencies[markerIndex], 'Hz')} · {display((db ? spectrum.decibels : spectrum.amplitudes)[markerIndex], db ? 'dB' : trace.unit)} · {trace.name}</output>
        <output>Resolution {display(spectrum.binWidth, 'Hz')} · Nyquist {display(spectrum.sampleRate / 2, 'Hz')}</output>
      </div>
      <p className={styles.note}>Measurements below refer to {trace.name}. All enabled traces remain visible; select a trace to inspect its measurements.</p>
      <dl className={styles.metrics}><div><dt>Dominant bin</dt><dd>{display(spectrum.dominantFrequency, 'Hz')}</dd></div><div><dt>THD</dt><dd>{display(spectrum.thd, '%')}</dd></div><div><dt>SNR</dt><dd>{display(spectrum.snr, 'dB')}</dd></div><div><dt>SINAD</dt><dd>{display(spectrum.sinad, 'dB')}</dd></div><div><dt>SFDR</dt><dd>{display(spectrum.sfdr, 'dB')}</dd></div></dl>
      {spectrum.harmonics.length > 0 && <div className={styles.controls} aria-label="Harmonic amplitudes">{spectrum.harmonics.map(harmonic => <output key={harmonic.order}>H{harmonic.order}: {display(harmonic.frequency, 'Hz')} · {display(harmonic.amplitude, trace.unit)}</output>)}</div>}
      {spectrum.metricsReason && <p className={styles.note}>{spectrum.metricsReason}</p>}
      {spectrum.warnings.map(warning => <p className={styles.note} key={warning}>{warning}</p>)}
    </>}
  </section>;
}
