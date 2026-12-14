"use client";
import { automaticFftCapture } from '../../lib/fft-quality';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Download, FolderOpen, MousePointer2, Pause, Play, Radio, RotateCcw, Save, Send, Share2, Trash2, Waves } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { stageAnalogContributionCircuit } from '../../lib/analog-contribution-draft';
import { captureCircuitJs, circuitJsElementName, circuitJsNodeOptions, CIRCUITJS_PROBE_COLORS, MAX_CIRCUITJS_PROBES, readCircuitJsProbe, supportsCircuitJsCurrent, validateCircuitJsText, type CircuitJsApi, type CircuitJsElement, type CircuitJsProbe } from '../../lib/circuitjs';
import { CIRCUITJS_LAB_STARTER } from '../../lib/circuitjs-starters';
import type { SimulationPayload } from '../../lib/simulator-contract';
import type { CircuitDocument } from '../../lib/circuit-document';
import { circuitJsGradingDocument } from '../../lib/circuitjs-grading';
import { generateSpiceDeckFromCircuitDocument } from '../../lib/circuit-spice';
import { circuitJsCaptureTimeLimit, circuitJsAnalysis, circuitJsAnalysisOptions, circuitJsAnalysisElements, type NativeAnalysisSettings, type NativeSourceOverride } from '../../lib/circuitjs-analysis';
import { ScopeResult, SimulationConsole, type SchematicCheckRequest } from './simulation-console';
import { ACQUISITION_SAMPLE_OPTIONS, startCircuitJsAcquisition, type CircuitJsAcquisition } from '../../lib/circuitjs-acquisition';
import { acquisitionSampleCapacity, MAX_ACQUISITION_SAMPLES } from '../../lib/acquisition-limits';
import type { JudgeKind } from '../../lib/challenges';
import styles from './circuitjs-workbench.module.css';
import { KiCadSymbolPalette } from './kicad-symbol-palette';
import { neutralCircuitJsPresentation } from '../../lib/circuitjs';
import { WorkspaceDivider } from './workspace-divider';
import { NativeAnalysisControls } from './native-analysis-controls';
import { SchematicProbeOverlay } from './schematic-probe-overlay';
import { applyNativeSource } from '../../lib/circuitjs-advanced';
import ReusableBlockLibrary from './reusable-block-library';
import DesignCheckPanel, { type CompletedDesignCheck, type DesignCheckSaveStatus } from './design-check-panel';
import { evaluateDesignChecks, type DesignCheck } from '../../lib/design-checks';
import { clearProbeAttachment, currentProbeElementAt, probeAttachment, probeNodeName, probePayloadAppearance, spiceProbeMatches, spiceProbePayloadAppearance, circuitPins, keepProbesAttached, type CircuitPin } from '../../lib/circuitjs-probes';
import { formatEngineering } from '../../lib/engineering';
import { InlineColorPicker } from './color-picker';
import { probeCursor } from '../../lib/probe-cursor';
import { NativeColorPickerBridge } from './native-color-picker-bridge';
import type { CaptureRequest } from './instrument-state';
import type { PracticeSolution } from '../../lib/practice-challenges';
import { PracticeAnswer } from './practice-answer';
import { useChallengeActionsTarget } from './challenge-split-workspace';
type CircuitWindow = Window & { CircuitJS1?: CircuitJsApi };
type SavedProbe = Omit<CircuitJsProbe, 'element'> & { elementIndex: number };
type SavedCircuit = { version: 1; circuit: string; probes: SavedProbe[]; duration?: number; samples?: number; analysisSettings?: NativeAnalysisSettings; starterRevision?: string };
const starterRevision = (text: string) => { let hash = 2166136261; for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619); return (hash >>> 0).toString(16); };
type AnalysisConfig = { initialNetlist: string; probe?: string | readonly string[]; challengeSlug?: string; judge?: JudgeKind; requireSchematic?: boolean; numericAnswer?: PracticeSolution };

function startsWithNativeCapture(type: NativeAnalysisSettings['type'], starterType: NativeAnalysisSettings['type']) {
  // DC lessons provide a live voltage readout before any explicit SPICE run.
  return type === 'transient' || (type === 'operating-point' && starterType === 'operating-point');
}

export function CircuitJsWorkbench({ fillWindow = false, initialCircuit = CIRCUITJS_LAB_STARTER, storageKey = 'lab', modelNote, onPrepareGrading, analysis, recommendedProbes, wiringInstructions, analysisDefaults, preferredInstrument, designChecks, acquisitionMode }: { fillWindow?: boolean; initialCircuit?: string; storageKey?: string; modelNote?: string; onPrepareGrading?: (document: CircuitDocument, deck: string) => void; analysis?: AnalysisConfig; recommendedProbes?: readonly string[]; wiringInstructions?: readonly string[]; analysisDefaults?: Partial<NativeAnalysisSettings>; preferredInstrument?: 'scope' | 'logic' | 'dc'; designChecks?: readonly DesignCheck[]; acquisitionMode?: 'restart-record' | 'live' }) {
  const router = useRouter();
  const challengeActionsTarget = useChallengeActionsTarget();
  const [answerOpen, setAnswerOpen] = useState(false);
  const numericAnswer = analysis?.numericAnswer;
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const apiRef = useRef<CircuitJsApi | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const probesRef = useRef<CircuitJsProbe[]>([]);
  const modeRef = useRef<'edit' | 'voltage' | 'current'>('edit');
  const cancelCaptureRef = useRef<((message?: string) => void) | null>(null);
  const restoredProbesRef = useRef<SavedProbe[] | null>(null);
  const mountedRef = useRef(true);
  const liveRef = useRef<CircuitJsAcquisition | null>(null);
  const liveConfigRef = useRef({ duration: 0.01, samples: 65536, restart: true, record: false, onComplete: () => {} });
  const initialRecordRef = useRef(false);
  const spiceResultVersionRef = useRef(0);
  const captureRef = useRef<() => void>(() => {});
  const lastPublishedRef = useRef(0);
  const [ready, setReady] = useState(false);
  const [nativeApi, setNativeApi] = useState<CircuitJsApi | null>(null);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('Loading the CircuitJS editor…');
  const [error, setError] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [elements, setElements] = useState<CircuitJsElement[]>([]);
  const [probes, setProbes] = useState<CircuitJsProbe[]>([]);
  const [primaryProbeId, setPrimaryProbeId] = useState<string | null>(null);
  const selectedProbeId = primaryProbeId;
  const [selectedSpiceTraceIds,setSelectedSpiceTraceIds] = useState<string[]>([]);
  const [selectedProbeIds, setSelectedProbeIds] = useState<string[]>([]);
  function setSelectedProbeId(id: string | null) { setPrimaryProbeId(id); setSelectedSpiceTraceIds([]); setSelectedProbeIds(id ? [id] : []); }

  const [selectedSpiceTraceId, setSelectedSpiceTraceId] = useState<string | null>(null);
  const [instrumentView, setInstrumentView] = useState<'scope' | 'spectrum' | 'logic' | 'dc' | 'all'>(preferredInstrument === 'dc' ? 'dc' : 'scope');
  const [fftQuality, setFftQuality] = useState<'auto'|'short'>('auto');
  useEffect(()=>{const timer=setTimeout(()=>{try{if(localStorage.getItem('anacode.fft.quality')==='short')setFftQuality('short');}catch{/* Default to automatic. */}},0);return()=>clearTimeout(timer);},[]);
  const autoFftRecordsRef = useRef(new WeakSet<number[]>());
  const autoFftPendingRef = useRef(false);
  const [fftLength, setFftLength] = useState<number | undefined>();
  const [spiceRunRequest, setSpiceRunRequest] = useState(0);
  const [spiceRunning, setSpiceRunning] = useState(false);
  const [gradeAction, setGradeAction] = useState<HTMLDivElement | null>(null);
  const [gradeFeedback, setGradeFeedback] = useState<HTMLDivElement | null>(null);
  const [schematicCheck, setSchematicCheck] = useState<SchematicCheckRequest | null>(null);
  const [designCheckFeedback, setDesignCheckFeedback] = useState<{ revision: number; feedback: CompletedDesignCheck; body?: string } | null>(null);
  const [values, setValues] = useState<Record<string, number>>({});
  const [mode, setMode] = useState<'edit' | 'voltage' | 'current'>('edit');
  const [selectedNode, setSelectedNode] = useState('');
  const [selectedCurrent, setSelectedCurrent] = useState('');
  const defaultDuration = analysisDefaults?.duration !== undefined ? String(analysisDefaults.duration) : storageKey === 'mosfet-gate-drive' ? '0.000004' : storageKey === 'transimpedance-stability' ? '0.00002' : '0.01';
  const defaultSamples = String(analysisDefaults?.samples ?? 65536);
  const starterAnalysisType = analysisDefaults?.type ?? (
    /^\s*\.ac\b/im.test(analysis?.initialNetlist ?? '') ? 'ac-sweep'
      : /^\s*\.dc\b/im.test(analysis?.initialNetlist ?? '') ? 'dc-sweep'
      : /^\s*\.op\b/im.test(analysis?.initialNetlist ?? '') ? 'operating-point'
      : 'transient'
  );
  const starterSettings: NativeAnalysisSettings = {
    startHz: 10, stopHz: 100000, dcStart: 0, dcStop: 5, dcStep: .05,
    ...analysisDefaults,
    type: starterAnalysisType,
    duration: Number(defaultDuration),
    samples: Number(defaultSamples),
  };
  const starterUsesNativeCapture = startsWithNativeCapture(starterAnalysisType, starterAnalysisType);
  const starterShowsTimeControls = starterUsesNativeCapture || starterAnalysisType === 'ac-sweep';
  const [duration, setDuration] = useState(defaultDuration);
  const [samples, setSamples] = useState(defaultSamples);
  const [capturing, setCapturing] = useState(false);
  const [captureProgress, setCaptureProgress] = useState(0);
  const [timeControlsOpen, setTimeControlsOpen] = useState(starterShowsTimeControls);
  const [payload, setPayload] = useState<SimulationPayload | null>(null);
  const [tab, setTab] = useState<'editor' | 'instruments' | 'analysis'>('instruments');
  const [layout, setLayout] = useState<'tabs' | 'stacked' | 'split'>('split');
  const [live, setLive] = useState(false);
  const [liveDepth, setLiveDepth] = useState(0);
  const [spicePayload, setSpicePayload] = useState<SimulationPayload | null>(null);
  const [resultSource, setResultSource] = useState<'circuit' | 'spice'>(starterUsesNativeCapture ? 'circuit' : 'spice');
  const [modelNotes, setModelNotes] = useState<string[]>([]);
  const [instrumentMaximized, setInstrumentMaximized] = useState(false);
  const [captureOrigin, setCaptureOrigin] = useState<'restart' | 'continue'>('restart');
  const [liveMode, setLiveMode] = useState<'record' | 'continuous'>(acquisitionMode === 'live' ? 'continuous' : 'record');
  const [labelEditor, setLabelEditor] = useState(false);
  const [netName, setNetName] = useState('');
  const [netStyle, setNetStyle] = useState<'plain' | 'flag'>('plain');
  const [updatedStarter, setUpdatedStarter] = useState(false);
  const currentStarterRevision = starterRevision(JSON.stringify({ circuit: initialCircuit, analysisDefaults, preferredInstrument, acquisitionMode }));
  const instrumentRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const measurementRef = useRef<HTMLDivElement>(null);
  const analysisRef = useRef<HTMLDivElement>(null);
  const probeDetailsRef = useRef<HTMLDetailsElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [editorPercent, setEditorPercent] = useState(56);
  const [editorHeight, setEditorHeight] = useState(640);
  const [probeHeight, setProbeHeight] = useState(210);
  const [resizing, setResizing] = useState(false);
  const [schematicTheme, setSchematicTheme] = useState<'follow' | 'light' | 'dark'>('follow');
  const themeRef = useRef(schematicTheme);
  const [analysisSettings, setAnalysisSettings] = useState(starterSettings);
  const settingsRef = useRef(analysisSettings);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key !== 'Escape') return; setSelectedProbeId(null); setSelectedSpiceTraceId(null); setLabelEditor(false); modeRef.current='edit';setMode('edit'); apiRef.current?.cancelDrawing(); const canvas=iframeRef.current?.contentDocument?.querySelector('canvas');if(canvas)canvas.style.cursor=''; };
    document.addEventListener('keydown',escape,true);
    return ()=>document.removeEventListener('keydown',escape,true);
  }, []);
  const spiceCurrentBindingsRef = useRef<{element:CircuitJsElement;expression:string;post?:number}[]>([]);
  const [spiceLinked, setSpiceLinked] = useState(false);
  const previousElementsRef = useRef<CircuitJsElement[]>([]);
  const probePinsRef = useRef<CircuitPin[]>([]);
  const previousAnalysisElementsRef = useRef<CircuitJsElement[]>([]);
  const revisionRef = useRef<number | undefined>(undefined);
  const sourceSnapshotsRef = useRef(new Map<CircuitJsElement, string>());
  const [circuitVersion, setCircuitVersion] = useState(0);
  const currentRevision = nativeApi?.getCircuitRevision?.() ?? circuitVersion;
  const shownDesignCheck = schematicCheck ? { kind: 'running' } as const
    : designCheckFeedback?.revision === currentRevision ? designCheckFeedback.feedback : null;
  const nodes = circuitJsNodeOptions(elements);
  const recommendedKey = recommendedProbes?.join('|') ?? '';
  const acceptSpiceResult = useCallback((result: SimulationPayload | null, source?: 'schematic'|'deck') => {
    if (result) {
      initialRecordRef.current = true;
      spiceResultVersionRef.current++;
    }
    if(result && autoFftPendingRef.current) { autoFftRecordsRef.current.add(result.x); autoFftPendingRef.current=false; }
    setSpicePayload(result && source==='schematic' && apiRef.current ? spiceProbePayloadAppearance(result,probesRef.current,apiRef.current,spiceCurrentBindingsRef.current) : result);
    setSpiceLinked(source === 'schematic');
    if (result) { setResultSource('spice'); setTab('instruments'); setInstrumentMaximized(false); setStatus(`${result.analysis === 'ac' ? 'AC response' : result.analysis === 'dc-sweep' ? 'DC sweep' : result.analysis === 'dc' ? 'DC operating point' : 'Transient response'} ready above.`); }
  }, []);
  useEffect(() => {
    themeRef.current = schematicTheme;
    const updateTheme = () => apiRef.current?.setTheme(schematicTheme === 'follow' ? (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light') : schematicTheme);
    updateTheme();
    const observer = new MutationObserver(updateTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, [schematicTheme]);
  useEffect(() => { settingsRef.current = analysisSettings; }, [analysisSettings]);
  useEffect(() => {
    const restore = setTimeout(() => { try {
      const saved = JSON.parse(localStorage.getItem('anacode:workbench-layout') ?? 'null');
      if (saved && typeof saved === 'object') {
        if (Number.isFinite(saved.editorPercent)) setEditorPercent(Math.max(30, Math.min(75, saved.editorPercent)));
        if (Number.isFinite(saved.editorHeight)) setEditorHeight(Math.max(300, Math.min(1200, saved.editorHeight)));
        if (Number.isFinite(saved.probeHeight)) setProbeHeight(Math.max(120, Math.min(600, saved.probeHeight)));
        if (['follow', 'light', 'dark'].includes(saved.schematicTheme)) setSchematicTheme(saved.schematicTheme);
      }
    } catch { /* Use defaults when local storage is unavailable. */ } }, 0);
    const dismiss = () => apiRef.current?.dismissEditors?.();
    document.addEventListener('pointerdown', dismiss);
    return () => { clearTimeout(restore); document.removeEventListener('pointerdown', dismiss); };
  }, []);
  const persistLayout = (patch: Record<string, unknown> = {}) => { try { localStorage.setItem('anacode:workbench-layout', JSON.stringify({ editorPercent, editorHeight, probeHeight, schematicTheme, ...patch })); } catch { /* Layout remains usable without storage. */ } };
  function stopLive() { const final = liveRef.current?.snapshot(); if (final) setPayload(final); liveRef.current?.stop(); liveRef.current = null; setLive(false); }
  function navigate(next: typeof tab) { setTab(next === 'analysis' ? 'instruments' : next); if (next === 'analysis') { const settings = analysisRef.current?.querySelector('details'); if (settings) settings.open = true; } }
  function changeAnalysis(next: NativeAnalysisSettings) {
    const changed = next.type !== settingsRef.current.type;
    settingsRef.current = next;
    setAnalysisSettings(next);
    if (changed) {
      stopLive(); setSpicePayload(null); setInstrumentMaximized(false); setTab('instruments');
      setTimeControlsOpen(next.type === 'transient');
      setResultSource(next.type === 'transient' ? 'circuit' : 'spice');
    }
  }
  function runAnalysis() {
    if (!ready || capturing || spiceRunning || !analysis) return;
    stopLive(); setError(null); setResultSource('spice'); setInstrumentMaximized(false); setTab('instruments');
    if (settingsRef.current.type !== 'transient') setTimeControlsOpen(false);
    setSpiceRunRequest(value => value + 1);
  }
  function submitCircuitForTests() {
    const api = apiRef.current;
    const problemSlug = analysis?.challengeSlug;
    if (!api || !ready || !problemSlug || !designChecks?.length || schematicCheck || capturing || spiceRunning) return;
    stopLive();
    setDesignCheckFeedback(null);
    const getRevision = () => api.getCircuitRevision?.() ?? circuitVersion;
    let revision = getRevision();
    let circuitSnapshot: string | undefined;
    setSchematicCheck({
      prepare: () => {
        try {
          circuitSnapshot = api.exportCircuit();
          const options = circuitJsAnalysisOptions(api);
          const preset = { ...starterSettings, acSource: starterSettings.acSource ?? options.sources[0]?.index };
          const requiredSourceIndices = [
            ...Object.keys(preset.sourceOverrides ?? {}).map(Number),
            ...(preset.type === 'ac-sweep' && preset.acSource !== undefined ? [preset.acSource] : []),
            ...(preset.type === 'dc-sweep' && preset.dcSource !== undefined ? [preset.dcSource] : []),
          ];
          if (requiredSourceIndices.some(index => !options.sources.some(source => source.index === index))) {
            throw new Error('Restore the lesson’s input sources before submitting the circuit.');
          }
          const prepared = circuitJsAnalysis(api, preset);
          const probeName = (name: string) => name.toLowerCase().replace(/^v\(([^)]+)\)$/, '$1');
          const targets = new Set(designChecks.flatMap(check => check.subtractNode ? [check.node, check.subtractNode] : [check.node]).map(probeName));
          const probes = [...new Set([
            ...prepared.probes,
            ...prepared.currentBindings.map(binding => binding.expression),
          ].filter(probe => targets.has(probeName(probe))))];
          if (!probes.length) throw new Error('Restore the lesson’s labeled measurement nodes before submitting the circuit.');
          return { ...prepared, probes, invalidationKey: currentInvalidationKey() };
        } finally {
          revision = getRevision();
        }
      },
      finish: outcome => {
        if (!mountedRef.current) return;
        setSchematicCheck(null);
        if (outcome.kind === 'cancelled' || revision !== getRevision()) {
          setDesignCheckFeedback({ revision: getRevision(), feedback: { kind: 'error', message: 'The circuit or analysis changed during testing. Submit the circuit again.' } });
          return;
        }
        const feedback: CompletedDesignCheck = outcome.kind === 'result'
          ? { kind: 'result', results: evaluateDesignChecks(designChecks, outcome.payload) }
          : outcome;
        if (!circuitSnapshot) {
          setDesignCheckFeedback({ revision, feedback });
          return;
        }
        const checks = feedback.kind === 'result'
          ? feedback.results.map(({ id, measured }) => ({ id, value: measured }))
          : designChecks.map(({ id }) => ({ id, value: null }));
        const body = JSON.stringify({
          problemSlug,
          problemVersion: 1,
          idempotencyKey: crypto.randomUUID(),
          simulation: { circuit: circuitSnapshot, checks },
        });
        setDesignCheckFeedback({ revision, body, feedback: { ...feedback, saveStatus: 'saving' } });
        void saveDesignCheck(body);
      },
    });
  }
  async function saveDesignCheck(body: string) {
    let saveStatus: DesignCheckSaveStatus = 'failed';
    try {
      const response = await fetch('/api/grade', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      if (response.status === 400 || response.status === 409 || response.status === 413) {
        saveStatus = 'resubmit';
      } else if (response.ok) {
        const receipt = await response.json() as { authenticated?: boolean; persisted?: boolean };
        if (receipt.authenticated === true && receipt.persisted === true) saveStatus = 'saved';
        if (receipt.authenticated === false && receipt.persisted === false) saveStatus = 'guest';
      }
    } catch {
      // The automatic check is already visible. Retry only the private save.
    }
    if (!mountedRef.current) return;
    setDesignCheckFeedback(previous => previous?.body === body
      ? { ...previous, body: saveStatus === 'failed' ? body : undefined, feedback: { ...previous.feedback, saveStatus } }
      : previous);
  }
  function retryDesignCheckSave() {
    if (!designCheckFeedback?.body || designCheckFeedback.feedback.saveStatus !== 'failed') return;
    const { body, feedback } = designCheckFeedback;
    setDesignCheckFeedback({ ...designCheckFeedback, feedback: { ...feedback, saveStatus: 'saving' } });
    void saveDesignCheck(body);
  }
  function startLive() {
    const api = apiRef.current; if (!api) return;
    initialRecordRef.current = true;
    liveRef.current?.stop();
    try {
      const connectionError = api.ensureAnalyzed?.();
      if (connectionError) throw new Error('Fix the schematic before measuring: ' + connectionError);
      liveConfigRef.current = { duration: Number(duration), samples: Number(samples), restart: captureOrigin === 'restart', record: liveMode === 'record', onComplete: () => {
        const result = liveRef.current?.snapshot(); if (result) setPayload(result);
        setLive(false); setStatus('Record complete. All instruments show the same captured time window.');
      } };
      liveRef.current = startCircuitJsAcquisition(api, probesRef.current, { ...liveConfigRef.current, onError: (message) => { if (mountedRef.current) { setError(message); setLive(false); } } });
      setLive(true); setResultSource('circuit'); setError(null); setStatus(liveMode === 'record' ? 'Recording from the selected start through the requested duration.' : 'Live measurements are following your circuit. Freeze to inspect a record.');
    } catch (cause) { liveRef.current = null; setLive(false); setError(cause instanceof Error ? cause.message : 'Unable to start measurements.'); }
  }
  function updateProbes(next: CircuitJsProbe[]) {
    const wasLive = Boolean(liveRef.current && !liveRef.current.stopped);
    const changed = next.length !== probesRef.current.length || next.some((probe, index) => { const previous = probesRef.current[index]; return !previous || probe.id !== previous.id || probe.element !== previous.element || probe.post !== previous.post || probe.kind !== previous.kind || probe.enabled !== previous.enabled; });
    probesRef.current = next; setProbes(next);
    liveRef.current?.updateAppearance(next);
    setPayload(previous => changed ? null : previous ? probePayloadAppearance(previous, next) : previous);
    setSpicePayload(previous=>previous && spiceLinked && apiRef.current ? spiceProbePayloadAppearance(previous,next,apiRef.current,spiceCurrentBindingsRef.current) : previous);
    if (wasLive && changed) startLive();
  }
  function prepareGrading() {
    const api = apiRef.current; if (!api) throw new Error('Wait for the circuit to load.');
    const connectionError = api.ensureAnalyzed?.();
    if (connectionError) throw new Error('Fix the schematic before grading: ' + connectionError);
    const document = circuitJsGradingDocument(api, storageKey);
    const generated = generateSpiceDeckFromCircuitDocument(document);
    onPrepareGrading?.(document, generated.deck);
    return document;
  }
  function prepareCircuit() {
    const api = apiRef.current; if (!api) throw new Error('Wait for the circuit to load.');
    const connectionError = api.ensureAnalyzed?.();
    if (connectionError) throw new Error('Fix the schematic before analysis: ' + connectionError);
    if (analysis?.requireSchematic) prepareGrading();
    const prepared = circuitJsAnalysis(api, { ...settingsRef.current, acSource: settingsRef.current.acSource ?? circuitJsAnalysisOptions(api).sources[0]?.index, duration: Number(duration), samples: Number(samples) });
    spiceCurrentBindingsRef.current = [...prepared.currentBindings, ...prepared.voltageBindings];
    const currents = probesRef.current.filter(probe=>probe.enabled && probe.kind==='current').map(probe=>{
      const binding=prepared.currentBindings.find(binding=>binding.element===probe.element);
      if (!binding) throw new Error('SPICE current probes require a voltage source or inductor. Use Capture all probes for other component currents.');
      return binding.expression;
    });
    setModelNotes(prepared.notes);
    return { ...prepared, probes: [...new Set([...prepared.probes,...currents])], invalidationKey: JSON.stringify([api.getCircuitRevision?.() ?? circuitVersion, settingsRef.current, duration, samples]) };
  }
  function currentInvalidationKey() { return JSON.stringify([apiRef.current?.getCircuitRevision?.() ?? circuitVersion, settingsRef.current, duration, samples]); }
  function applySource(index: number, source: NativeSourceOverride | undefined, expectedElement?: CircuitJsElement) {
    const api = apiRef.current; if (!api) throw new Error('Wait for the schematic to load.');
    // Refresh index-based model settings while allowing source edits to repair
    // a circuit whose present parameters cannot yet be simulated.
    api.ensureAnalyzed?.();
    if (expectedElement) {
      index = api.getElements().indexOf(expectedElement);
      if (index < 0) throw new Error('This source was removed. Select a source in the current schematic.');
    }
    if (source) applyNativeSource(api, index, source, Number(duration));
    const element = api.getElements()[index];
    if (element) sourceSnapshotsRef.current.set(element, element.exportElement());
    const sourceOverrides = { ...settingsRef.current.sourceOverrides };
    if (source) sourceOverrides[index] = source; else delete sourceOverrides[index];
    settingsRef.current = { ...settingsRef.current, sourceOverrides };
    setAnalysisSettings(settingsRef.current);
    setStatus(source ? 'Source waveform applied to the schematic and SPICE analysis.' : 'SPICE now uses the source stored in the schematic.');
  }
  function changeMode(next: typeof mode) {
    apiRef.current?.addElement('Select');
    modeRef.current = next;
    setMode(next);
    const canvas = iframeRef.current?.contentDocument?.querySelector('canvas');
    if (canvas) canvas.style.cursor = next === 'edit' ? '' : probeCursor(next);
    if (next !== 'edit') setStatus('Click once on any wire or terminal. Drag a probe grip to move it; Escape returns to editing.');
  }
  function restoreStarter() {
    const api = apiRef.current; if (!api) return;
    stopLive(); initialRecordRef.current = false;
    setUpdatedStarter(false);
    setDuration(defaultDuration); setSamples(defaultSamples); setCaptureOrigin('restart');
    updateProbes([]); setPayload(null); setSpicePayload(null); previousElementsRef.current = [];
    settingsRef.current = starterSettings;
    setAnalysisSettings(starterSettings);
    setResultSource(starterUsesNativeCapture ? 'circuit' : 'spice');
    setTimeControlsOpen(starterShowsTimeControls);
    api.importCircuit(neutralCircuitJsPresentation(initialCircuit), false); api.compactComponentLeads?.();
    try {
      for (const [index, source] of Object.entries(settingsRef.current.sourceOverrides ?? {})) applyNativeSource(api, Number(index), source, Number(defaultDuration));
      api.setSimRunning(true); setStatus('Starter circuit restored.'); setError(null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Check the starter source settings.'); }
  }
  function addProbe(element: CircuitJsElement, post: number, kind: 'voltage' | 'current', suggestedName?: string) {
    const current = probesRef.current;
    if (current.length >= MAX_CIRCUITJS_PROBES) { setError('The oscilloscope supports up to 32 probes. Remove a probe to add another.'); return; }
    if (kind === 'current' && !supportsCircuitJsCurrent(element)) { setError('Choose a two-terminal component to measure branch current.'); return; }
    if (current.some((probe) => probe.kind === kind && (kind === 'current' ? probe.element === element : probe.element.getNodeId(probe.post) === element.getNodeId(post)))) { setStatus('This node or component already has a probe.'); return; }
    const index = apiRef.current?.getElements().indexOf(element) ?? 0;
    const name = suggestedName ?? (kind === 'voltage' ? `V(node ${element.getNodeId(post)})` : `I(${circuitJsElementName(element, index)})`);
    const attachment = kind === 'voltage' ? clearProbeAttachment(apiRef.current!.getElements(), element, post) : { element, post };
    updateProbes([...current, { id: crypto.randomUUID(), name, kind, ...attachment, color: CIRCUITJS_PROBE_COLORS[current.length % CIRCUITJS_PROBE_COLORS.length], enabled: true }]);
    setError(null); setStatus(`${name} added. Capture to compare all enabled probes.`);
  }
  useEffect(() => {
    mountedRef.current = true;
    let initialized = false;
    let observedElements: CircuitJsElement[] = [];
    let observedRevision: number | undefined;
    let detach = () => {};
    const started = Date.now();
    const timer = setInterval(() => {
      let nativeWindow: CircuitWindow | null;
      let api: CircuitJsApi | undefined;
      try { nativeWindow = iframeRef.current?.contentWindow as CircuitWindow | null; api = nativeWindow?.CircuitJS1; }
      catch { clearInterval(timer); setError('The editor was blocked by the browser’s embedding policy. Reload after correcting the same-origin frame policy.'); return; }
      if (!api) {
        if (Date.now() - started > 30_000) setError('The editor did not load. Reload the page and check that the local CircuitJS assets are available.');
        return;
      }
      if (!initialized) {
        initialized = true;
        apiRef.current = api; setNativeApi(api);
        api.setTheme(themeRef.current === 'follow' ? (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light') : themeRef.current);
        let starter = initialCircuit;
        let freshStarter = true;
        try {
          const saved = JSON.parse(localStorage.getItem(`anacode:circuitjs:${storageKey}`) ?? 'null') as SavedCircuit | null;
          if (saved?.version === 1 && typeof saved.circuit === 'string') {
            setUpdatedStarter(saved.starterRevision !== currentStarterRevision);
            freshStarter = false;
            starter = validateCircuitJsText(saved.circuit); restoredProbesRef.current = Array.isArray(saved.probes) ? saved.probes.slice(0, MAX_CIRCUITJS_PROBES) : null;
            if (typeof saved.duration === 'number' && saved.duration >= 1e-9 && saved.duration <= 10) setDuration(String(saved.duration));
            if (typeof saved.samples === 'number' && Number.isInteger(saved.samples) && saved.samples >= 128 && saved.samples <= MAX_ACQUISITION_SAMPLES) setSamples(String(saved.samples));
            if (saved.analysisSettings && typeof saved.analysisSettings === 'object') {
              settingsRef.current = { ...settingsRef.current, ...saved.analysisSettings };
              setAnalysisSettings(settingsRef.current);
              const useNativeCapture = startsWithNativeCapture(settingsRef.current.type, starterAnalysisType);
              setResultSource(useNativeCapture ? 'circuit' : 'spice');
              setTimeControlsOpen(useNativeCapture || settingsRef.current.type === 'ac-sweep');
            }
          }
        } catch { /* Corrupt or unavailable local storage leaves the authored starter intact. */ }
        api.onanalyze = () => {
          const revision = api.getCircuitRevision?.();
          if (revision !== undefined && revisionRef.current === revision) return;
          revisionRef.current = revision;
          setCircuitVersion(value => value + 1);
          const resumeLive = Boolean(liveRef.current && !liveRef.current.stopped);
          if (liveRef.current) { liveRef.current.stop(); liveRef.current = null; }
          setSpicePayload(null);
          setPayload(null);
          const nativeElements = api.getElements();
          const analysisElements = circuitJsAnalysisElements(api);
          const before = previousElementsRef.current;
          if (before.length) {
            const remap = <T,>(values?: Record<number, T>, previousElements = before, nextElements = nativeElements) => Object.fromEntries(Object.entries(values ?? {}).flatMap(([index, value]) => { const nextIndex = nextElements.indexOf(previousElements[Number(index)]); return nextIndex < 0 ? [] : [[nextIndex, value]]; })) as Record<number, T>;
            const current = settingsRef.current;
            const retainedOverrides = Object.fromEntries(Object.entries(current.sourceOverrides ?? {}).filter(([index]) => {
              const element = before[Number(index)], previous = sourceSnapshotsRef.current.get(element);
              return element && (previous === undefined || previous === element.exportElement());
            }));
            const remapIndex = (index?: number) => { const next = index === undefined ? -1 : nativeElements.indexOf(before[index]); return next < 0 ? undefined : next; };
            settingsRef.current = { ...current, sourceOverrides: remap(retainedOverrides), models: remap(current.models, previousAnalysisElementsRef.current, analysisElements), acSource: remapIndex(current.acSource), dcSource: remapIndex(current.dcSource) };
            setAnalysisSettings(settingsRef.current);
          }
          previousElementsRef.current = nativeElements;
          previousAnalysisElementsRef.current = analysisElements;
          sourceSnapshotsRef.current = new Map(nativeElements.map(element => [element, element.exportElement()]));
          setError(api.getStopMessage());
          setElements(nativeElements);
          const previous = keepProbesAttached(probesRef.current, nativeElements, probePinsRef.current);
          probePinsRef.current = circuitPins(nativeElements);
          if (restoredProbesRef.current) {
            const restored = restoredProbesRef.current.flatMap((probe) => {
              const element = nativeElements[probe.elementIndex];
              if (!element || !['voltage', 'current'].includes(probe.kind) || !Number.isInteger(probe.post) || probe.post < 0 || probe.post >= element.getPostCount()) return [];
              return [{ ...probe, id: typeof probe.id === 'string' ? probe.id : crypto.randomUUID(), name: String(probe.name).slice(0, 80), color: /^#[a-f\d]{6}$/i.test(probe.color) ? probe.color : CIRCUITJS_PROBE_COLORS[0], element, enabled: probe.enabled !== false,
                anchorFraction: Number.isFinite(probe.anchorFraction) ? Math.max(0, Math.min(1, probe.anchorFraction!)) : undefined,
                markerOffset: probe.markerOffset && Number.isFinite(probe.markerOffset.x) && Number.isFinite(probe.markerOffset.y) ? { x: Math.max(-200, Math.min(200, probe.markerOffset.x)), y: Math.max(-200, Math.min(200, probe.markerOffset.y)) } : undefined }];
            });
            restoredProbesRef.current = null;
            probesRef.current = restored; setProbes(restored);
          } else if (previous.length) { probesRef.current = previous; setProbes(previous); }
          else {
            const allNodes = circuitJsNodeOptions(nativeElements).filter((node) => node.id !== 0);
            const requested = recommendedKey.split('|').filter(Boolean);
            const recommended = requested.flatMap((name) => { const node = allNodes.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase()); return node ? [node] : []; });
            const inputs = allNodes.filter(node => /^(vin|in|input|bits|clk|clock)$/i.test(node.name) && !recommended.some(candidate => candidate.id === node.id));
            const nodeOptions = recommended.length ? [...inputs, ...recommended].slice(0, MAX_CIRCUITJS_PROBES) : allNodes.slice(0, 2);
            const defaults: CircuitJsProbe[] = nodeOptions.map((node, index) => ({ id: crypto.randomUUID(), name: `V(${node.name.includes('·') ? `node ${node.id}` : node.name})`, kind: 'voltage', ...clearProbeAttachment(nativeElements, node.element, node.post), color: CIRCUITJS_PROBE_COLORS[index], enabled: true }));
            probesRef.current = defaults; setProbes(defaults);
          }
          if (resumeLive) {
            try {
              if (api.getStopMessage()) throw new Error(api.getStopMessage()!);
              liveRef.current = startCircuitJsAcquisition(api, probesRef.current, { ...liveConfigRef.current, onError: (message) => { setError(message); setLive(false); } });
              setStatus('Live measurements restarted for the updated circuit.');
            } catch (cause) { setLive(false); setError(cause instanceof Error ? cause.message : 'Update the probes to resume live measurements.'); }
          }
        };
        api.importCircuit(neutralCircuitJsPresentation(starter), false);
        if (freshStarter) {
          api.compactComponentLeads?.();
          for (const [index, source] of Object.entries(settingsRef.current.sourceOverrides ?? {})) applyNativeSource(api, Number(index), source, settingsRef.current.duration);
        }
        api.setSimRunning(true);
        const nativeDocument = nativeWindow!.document;
        const click = (event: MouseEvent) => {
          if (event.target !== nativeDocument.querySelector('canvas')) return;
          if (event.type === 'mousedown' && !event.ctrlKey && !event.metaKey) { setSelectedProbeId(null); setSelectedSpiceTraceId(null); }
          if (modeRef.current === 'edit') return;
          event.preventDefault(); event.stopImmediatePropagation();
          if (event.type !== 'mousedown' || cancelCaptureRef.current) return;
          const canvas = event.target as HTMLCanvasElement;
          const rect = canvas.getBoundingClientRect();
          const connectionError=api.ensureAnalyzed?.(); if(connectionError){setError(connectionError);return;}
          const hit = api.hitTest?.(event.clientX - rect.left, event.clientY - rect.top);
          const element = modeRef.current === 'current' ? currentProbeElementAt(api, event.clientX - rect.left, event.clientY - rect.top) : hit?.element;
          if (!element || element.getPostCount() < 1) { setStatus('Click a wire or component terminal to place a probe.'); return; }
          const post = hit?.element === element ? hit.post : 0;
          // Native hit testing identifies the wire; all its terminals share one solved node.
          const current = probesRef.current;
          const kind = modeRef.current;
          if (kind === 'current' && !supportsCircuitJsCurrent(element)) { setError('Click a scalar wire or a two-terminal component to measure its branch current.'); return; }
          if (current.length >= MAX_CIRCUITJS_PROBES) { setError('A maximum of 32 probes is supported.'); return; }
          if (current.some((probe) => probe.kind === kind && (kind === 'current' ? probe.element === element : probe.element.getNodeId(probe.post) === element.getNodeId(post)))) { setStatus('That node already has a probe. Drag its colored grip to reposition it.'); return; }
          const index = api.getElements().indexOf(element);
          const label = probeNodeName(api, element, post);
          const name = kind === 'voltage' ? `V(${label})` : `I(${circuitJsElementName(element, index)})`;
          const next = [...current, { id: crypto.randomUUID(), name, kind, ...probeAttachment(element, post, hit?.x, hit?.y, hit?.pathFraction), color: CIRCUITJS_PROBE_COLORS[current.length % CIRCUITJS_PROBE_COLORS.length], enabled: true }];
          probesRef.current = next; setProbes(next); setPayload(null);
          if (liveRef.current && !liveRef.current.stopped) {
            liveRef.current.stop();
            try { liveRef.current = startCircuitJsAcquisition(api, next, { ...liveConfigRef.current, onError: (message) => { setError(message); setLive(false); } }); }
            catch (cause) { liveRef.current = null; setLive(false); setError(cause instanceof Error ? cause.message : 'Unable to update live probes.'); return; }
          }
          setError(null); setStatus(`${name} added.`);
        };
        const events = ['mousedown', 'mouseup', 'click'] as const;
        const escape = (event: KeyboardEvent) => {
          if (event.key === 'Escape') { api.cancelDrawing(); setLabelEditor(false); setSelectedProbeId(null); setSelectedSpiceTraceId(null); modeRef.current = 'edit'; setMode('edit'); const canvas = nativeDocument.querySelector('canvas'); if (canvas) canvas.style.cursor = ''; }
          if (modeRef.current !== 'edit' || event.key.toLowerCase() !== 'r' || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.repeat) return;
          if ((event.target as Element | null)?.closest?.('input,textarea,select,[contenteditable=true]')) return;
          const label = api.getHoveredElement(), angle = label?.getLabelAngle?.();
          if (label?.getType() !== 'LabeledNodeElm' || angle === null || angle === undefined || !label.setLabelAngle) return;
          event.preventDefault(); event.stopImmediatePropagation();
          const issue = label.setLabelAngle(angle + (event.shiftKey ? -90 : 90));
          if (issue) setError(issue); else setStatus('Net label rotated. R rotates clockwise; Shift+R rotates back.');
        };
        // detach() removes this listener together with the native click handlers.
        // eslint-disable-next-line @eslint-react/web-api-no-leaked-event-listener
        nativeDocument.addEventListener('keydown', escape, true);
        // detach() below removes all three listeners from the effect's cleanup.
        // eslint-disable-next-line @eslint-react/web-api-no-leaked-event-listener
        events.forEach((event) => nativeDocument.addEventListener(event, click, true));
        let zoomFrame = 0;
        let wheelZoom = 0;
        let zoomPointer: WheelEvent;
        const wheel = (event: WheelEvent) => {
          // Native iframe wheel events cannot scroll their parent document.
          if ((event.target as Element | null)?.tagName !== 'CANVAS') return;
          event.preventDefault(); event.stopImmediatePropagation();
          const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
          const delta = event.deltaY * unit;
          if (!delta || !Number.isFinite(delta)) return;
          if (event.ctrlKey || event.metaKey) {
            // Merge trackpad events into one paint while preserving fractional movement.
            wheelZoom += delta;
            zoomPointer = event;
            if (!zoomFrame) {
              zoomFrame = requestAnimationFrame(() => {
                zoomFrame = 0;
                const pixels = Math.max(-100, Math.min(100, wheelZoom));
                wheelZoom = 0;
                if (!pixels) return;
                const bounds = (zoomPointer.target as HTMLCanvasElement).getBoundingClientRect();
                api.zoomAt(1.18 ** (-pixels / 100), zoomPointer.clientX - bounds.left, zoomPointer.clientY - bounds.top);
              });
            }
            return;
          }
          for (let parent = iframeRef.current?.parentElement; parent; parent = parent.parentElement) {
            if (!['auto', 'scroll'].includes(window.getComputedStyle(parent).overflowY)) continue;
            const remaining = parent.scrollHeight - parent.clientHeight - parent.scrollTop;
            if ((delta > 0 && remaining > 1) || (delta < 0 && parent.scrollTop > 0)) {
              parent.scrollTop += delta;
              return;
            }
          }
          window.scrollBy({ top: delta, behavior: 'instant' });
        };
        // This listener is removed by detach() in the effect cleanup below.
        // eslint-disable-next-line @eslint-react/web-api-no-leaked-event-listener
        nativeDocument.addEventListener('wheel', wheel, { capture: true, passive: false });
        detach = () => {
          cancelAnimationFrame(zoomFrame);
          events.forEach((event) => nativeDocument.removeEventListener(event, click, true));
          nativeDocument.removeEventListener('wheel', wheel, true);
          nativeDocument.removeEventListener('keydown', escape, true);
        };
        setReady(true); setStatus('Editor ready. Draw circuits, choose any node, and capture multiple probes.');
        // Allow restored capture duration and sample count to reach the render.
        return;
      }
      setRunning(api.isRunning());
      // Observe paused edits before the next solve without polling waveform values.
      const currentElements = api.getElements();
      const currentRevision = api.getCircuitRevision?.();
      if (currentRevision !== observedRevision || currentElements.length !== observedElements.length || currentElements.some((element, index) => element !== observedElements[index])) {
        observedRevision = currentRevision;
        observedElements = currentElements;
        setCircuitVersion(value => value + 1);
      }
      const stop = api.getStopMessage();
      if (!initialRecordRef.current && modeRef.current === 'edit' && startsWithNativeCapture(settingsRef.current.type, starterAnalysisType) && api.resetSimulation && probesRef.current.some(probe => probe.enabled) && !stop) {
        initialRecordRef.current = true;
        captureRef.current();
      }
      if (stop) { setError(stop); cancelCaptureRef.current?.(stop); if (liveRef.current) { liveRef.current.stop(); liveRef.current = null; setLive(false); } }
      if (liveRef.current && !liveRef.current.stopped && performance.now() - lastPublishedRef.current >= 500) {
        const result = liveRef.current.snapshot();
        if (result) { setPayload(result); setLiveDepth(result.x.length); }
        lastPublishedRef.current = performance.now();
      }
      if (probeDetailsRef.current?.open) {
        const readings = Object.fromEntries(probesRef.current.map(probe => [probe.id, readCircuitJsProbe(probe)]));
        setValues(previous => Object.keys(previous).length === Object.keys(readings).length && Object.entries(readings).every(([id, value]) => Object.is(previous[id], value)) ? previous : readings);
      }
    }, 150);
    return () => {
      mountedRef.current = false; clearInterval(timer); detach(); cancelCaptureRef.current?.();
      liveRef.current?.stop(); liveRef.current = null;
      if (apiRef.current) { apiRef.current.setSimRunning(false); apiRef.current.onanalyze = undefined; }
      apiRef.current = null;
    };
  }, [initialCircuit, storageKey, recommendedKey, currentStarterRevision, starterAnalysisType]);
  function storeCircuitDraft(api: CircuitJsApi, circuit: string) {
    const nativeElements = api.getElements();
    const saved: SavedCircuit = { version: 1, circuit, starterRevision: currentStarterRevision, duration: Number(duration), samples: Number(samples), analysisSettings: settingsRef.current, probes: probesRef.current.map(({ element, ...probe }) => ({ ...probe, elementIndex: nativeElements.indexOf(element) })) };
    try { localStorage.setItem(`anacode:circuitjs:${storageKey}`, JSON.stringify(saved)); }
    catch { throw new Error('Browser storage is full or unavailable. Export the circuit to keep a copy.'); }
  }
  function saveCircuit(download: boolean) {
    const api = apiRef.current; if (!api) return;
    const circuit = api.exportCircuit();
    if (download) {
      const url = URL.createObjectURL(new Blob([circuit], { type: 'text/plain;charset=utf-8' }));
      const link = document.createElement('a'); link.href = url; link.download = `${storageKey}.circuitjs.txt`; link.click(); URL.revokeObjectURL(url);
      setStatus('CircuitJS circuit exported. It opens in this editor or upstream CircuitJS.');
      return;
    }
    try { storeCircuitDraft(api, circuit); setStatus('Circuit and probes saved in this browser.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save the circuit.'); }
  }
  function openCircuitContribution() {
    const api = apiRef.current;
    if (!api) return;
    const problem = analysis?.challengeSlug;
    const kind = problem ? 'solution' : 'question';
    setShareError(null);
    try {
      const circuit = api.exportCircuit();
      stageAnalogContributionCircuit(kind, problem, circuit);
      storeCircuitDraft(api, circuit);
      const query = new URLSearchParams({ kind, track: 'analog', circuit: 'draft' });
      if (problem) query.set('problem', problem);
      router.push(`/contribute?${query}`);
    } catch (cause) { setShareError(cause instanceof Error ? cause.message : 'Could not attach the current circuit.'); }
  }
  async function capture(record = { duration: Number(duration), samples: Number(samples), settleDuration: settingsRef.current.settleDuration ?? 0 }) {
    const api = apiRef.current; if (!api) return;
    if (cancelCaptureRef.current) return;
    initialRecordRef.current = true;
    const versionAtStart = spiceResultVersionRef.current;
    try {
      setError(null); setCapturing(true); setCaptureProgress(0); setStatus('Capturing all enabled probes…');
      stopLive();
      const connectionError = api.ensureAnalyzed?.();
      if (connectionError) throw new Error('Fix the schematic before capturing: ' + connectionError);
      const capture = captureCircuitJs(api, probesRef.current, record.duration, record.samples, { restart: captureOrigin === 'restart', settleDuration: record.settleDuration, onProgress: progress => { if (mountedRef.current) setCaptureProgress(Math.min(100, Math.round(100 * progress.time / (record.duration + record.settleDuration)))); } });
      cancelCaptureRef.current = capture.cancel;
      const result = await capture.result;
      if (!mountedRef.current) return;
      if(autoFftPendingRef.current) {autoFftRecordsRef.current.add(result.x);autoFftPendingRef.current=false;}
      setPayload(probePayloadAppearance(result, probesRef.current));
      // Retain a completed native record without replacing a newer SPICE result on screen.
      if (versionAtStart === spiceResultVersionRef.current) {
        // A background capture can finish while the learner is editing the schematic.
        setResultSource('circuit');
        setStatus(`Captured ${result.x.length.toLocaleString()} solver samples across ${result.traces.length} probes.`);
      }
    } catch (cause) { if (mountedRef.current && versionAtStart === spiceResultVersionRef.current) setError(cause instanceof Error ? cause.message : 'Capture failed.'); }
    finally {
      autoFftPendingRef.current = false;
      cancelCaptureRef.current = null;
      if (mountedRef.current) {
        setRunning(api.isRunning());
        setCapturing(false);
      }
    }
  }
  const displayedPayload = resultSource === 'spice' ? spicePayload : payload;
  const enabledProbeCount = probes.filter(probe => probe.enabled).length;
  const captureCapacity = acquisitionSampleCapacity(enabledProbeCount);
  const analysisAction = ({ 'ac-sweep': 'Run AC sweep', 'dc-sweep': 'Run DC sweep', 'operating-point': 'Measure DC operating point', transient: 'Run transient analysis' } as const)[analysisSettings.type];
  const resultName = (result: SimulationPayload) => result.analysis === 'ac' ? 'AC frequency response' : result.analysis === 'dc-sweep' ? 'DC transfer curve' : result.analysis === 'dc' ? 'DC operating point' : 'Time capture';
  const normalizeNode = (name: string) => name.toLowerCase().replace(/^∠?v\((.*)\)$/, '$1').replace(/^node\s+/, 'node');
  const resultTraces = (result: SimulationPayload) => [...result.traces, ...result.operatingPoint.map(point => ({ ...point, id: point.name, node: point.name, quantity: /^i\(/i.test(point.name) || point.unit==='A' ? 'current' : 'voltage', color: undefined }))];
  const traceForProbe = (probe: CircuitJsProbe, result: SimulationPayload | null) => {
    if (!result) return undefined;
    if (result.engine === 'circuitjs1') return result.traces.find(trace => trace.id === probe.id);
    if (!spiceLinked || !apiRef.current) return undefined;
    const api=apiRef.current;
    return resultTraces(result).find(trace=>spiceProbeMatches(probe,trace,api,spiceCurrentBindingsRef.current));
  };
  const selectProbe = (id: string, additive = false) => {
    const next = additive ? selectedProbeIds.includes(id) ? selectedProbeIds.filter(value=>value!==id) : [...selectedProbeIds,id] : [id];
    setSelectedProbeIds(next); setPrimaryProbeId(next.includes(id) ? id : next.at(-1) ?? null);
    setSelectedSpiceTraceIds(next.flatMap(id=>{const probe=probesRef.current.find(p=>p.id===id);const trace=probe&&traceForProbe(probe,spicePayload);return trace?[trace.id]:[];}));
    const primaryId = next.includes(id) ? id : next.at(-1);
    const probe = probesRef.current.find(probe => probe.id === primaryId);
    setSelectedSpiceTraceId(probe ? traceForProbe(probe, spicePayload)?.id ?? null : null);
  };
  const selectTrace = (id: string | null, additive = false) => {
    setSelectedSpiceTraceId(resultSource === 'spice' ? id : null);
    if (!id) { setSelectedProbeId(null); return; }
    if(resultSource==='spice' && !spiceLinked) { setSelectedProbeId(null); return; }
    const trace = displayedPayload ? resultTraces(displayedPayload).find(trace=>trace.id===id) : undefined, api=apiRef.current;
    const probe = probesRef.current.find(probe => probe.id === id || (api && trace && resultSource==='spice' && spiceProbeMatches(probe,trace,api,spiceCurrentBindingsRef.current)));
    if (probe) { if (!probe.enabled) updateProbes(probesRef.current.map(candidate=>candidate.id===probe.id?{...candidate,enabled:true}:candidate)); selectProbe(probe.id, additive); return; }
    if (!api || !trace || capturing) { setSelectedProbeId(null); return; }
    if(/^i\(/i.test((trace.node??trace.name).replace(/^∠/,''))) {
      const binding=spiceCurrentBindingsRef.current.find(binding=>binding.expression.toLowerCase()===(trace.node??trace.name).replace(/^∠/,'').toLowerCase());
      if(!binding || !supportsCircuitJsCurrent(binding.element) || probesRef.current.length>=MAX_CIRCUITJS_PROBES) {setSelectedProbeId(null);return;}
      const added:CircuitJsProbe={id:crypto.randomUUID(),name:`I(${circuitJsElementName(binding.element,api.getElements().indexOf(binding.element))})`,kind:'current',element:binding.element,post:0,color:trace.color??CIRCUITJS_PROBE_COLORS[probesRef.current.length%CIRCUITJS_PROBE_COLORS.length],enabled:true};
      updateProbes([...probesRef.current,added]);setSelectedProbeId(added.id);return;
    }
    const binding = spiceCurrentBindingsRef.current.find(binding=>binding.post!==undefined && normalizeNode(binding.expression)===normalizeNode(trace.node ?? trace.name));
    const node = binding ? {element:binding.element,post:binding.post!} : undefined;
    if (!node || probesRef.current.length >= MAX_CIRCUITJS_PROBES) { setSelectedProbeId(null); return; }
    const added: CircuitJsProbe = { id: crypto.randomUUID(), name: `V(${probeNodeName(api,node.element,node.post)})`, kind:'voltage', ...clearProbeAttachment(api.getElements(),node.element,node.post), color: trace.color ?? CIRCUITJS_PROBE_COLORS[probesRef.current.length % CIRCUITJS_PROBE_COLORS.length], enabled:true };
    updateProbes([...probesRef.current, added]); setSelectedProbeId(added.id);
  };
  const selectedTraceId = resultSource === 'spice' ? selectedSpiceTraceId : selectedProbeId;
  function recordWithSettings(record: {duration:number;samples:number;settleDuration?:number}) {
    if (capturing || spiceRunning) return;
    if (live) stopLive();
    const settleDuration = record.settleDuration ?? settingsRef.current.settleDuration ?? 0;
    if (!Number.isFinite(record.duration) || !Number.isFinite(settleDuration) || settleDuration < 0 || record.duration + settleDuration > 10) { setError('The capture and settling time together must be at most 10 seconds.'); return; }
    settingsRef.current = { ...settingsRef.current, settleDuration };
    setAnalysisSettings(settingsRef.current);
    setDuration(String(record.duration)); setSamples(String(record.samples));
    if (resultSource === 'spice' && analysis) setSpiceRunRequest(value => value + 1);
    else void capture({ ...record, settleDuration });
  }
  function requestFftCapture(request: CaptureRequest) {
    setFftLength(request.fftLength); setInstrumentView('spectrum');
    setStatus(request.reason);
    const requestedSamples = request.recordDuration === undefined ? Math.max(Number(samples), request.minimumSamples) : request.minimumSamples;
    recordWithSettings({ duration: request.recordDuration ?? Number(duration), samples: Math.min(MAX_ACQUISITION_SAMPLES, requestedSamples), settleDuration: request.settleDuration });
  }
  useEffect(() => { captureRef.current = () => { void capture(); }; });
  useEffect(() => {
    if(fftQuality!=='auto' || !['spectrum','all'].includes(instrumentView) || !displayedPayload || displayedPayload.analysis!=='transient' || !ready || capturing || spiceRunning || schematicCheck || (resultSource==='spice'&&!spiceLinked) || autoFftRecordsRef.current.has(displayedPayload.x)) return;
    const timer=setTimeout(()=>{
      autoFftRecordsRef.current.add(displayedPayload.x);
      try { const request=automaticFftCapture(displayedPayload.x,displayedPayload.traces,apiRef.current ? circuitJsCaptureTimeLimit(apiRef.current) : 10); if(request){autoFftPendingRef.current=true;requestFftCapture(request);} }
      catch(cause){setError(cause instanceof Error?cause.message:'Automatic FFT capture failed.');}
    },0);
    return ()=>clearTimeout(timer);
  });
  function changeFftQuality(quality:'auto'|'short') {
    setFftQuality(quality);try{localStorage.setItem('anacode.fft.quality',quality);}catch{/* Session choice still works. */}
    if(quality==='short') { setFftLength(8192); recordWithSettings({duration:Number(defaultDuration),samples:8192,settleDuration:0}); }
    else if(displayedPayload)autoFftRecordsRef.current.delete(displayedPayload.x);
  }
  const runLabel = running ? 'Pause' : 'Run';
  const runActions = <div className={`${styles.toolbarGroup} ${styles.runActions}`} role="group" aria-label="Run and submit">
    <button type="button" disabled={!ready || capturing} aria-label={runLabel} title={runLabel} onClick={() => {
      apiRef.current?.setSimRunning(!running);
      setRunning(!running);
    }}>{running ? <Pause size={15} aria-hidden="true"/> : <Play size={15} aria-hidden="true"/>}<span className={styles.runLabel}>{runLabel}</span></button>
    {numericAnswer && <div className={styles.gradeAction}>
      <button type="button" aria-controls="submit-answer" aria-expanded={answerOpen} onClick={() => setAnswerOpen(open => !open)}>
        <Send size={15} aria-hidden="true"/> {answerOpen ? 'Hide answer' : 'Submit answer'}
      </button>
    </div>}
    {analysis?.judge && <div className={styles.gradeAction} ref={setGradeAction}/>}
    {analysis && !analysis.judge && Boolean(designChecks?.length) && <div className={styles.gradeAction}>
      <button type="button" disabled={!ready || capturing || spiceRunning || Boolean(schematicCheck)} onClick={submitCircuitForTests}>
        <Send size={15} aria-hidden="true" /> {schematicCheck ? 'Testing circuit…' : 'Submit circuit'}
      </button>
    </div>}
  </div>;

  return <section className={styles.workbench} data-fill-window={fillWindow || undefined} data-resizing={resizing || undefined} aria-label="CircuitJS schematic and simulation workspace">
    <NativeColorPickerBridge frame={iframeRef} ready={ready}/>
    {challengeActionsTarget && createPortal(runActions, challengeActionsTarget)}
    <div className={styles.toolbar}>
      {challengeActionsTarget === undefined && runActions}
      <div className={`${styles.toolbarGroup} ${styles.toolbarViews}`} role="group" aria-label="Workbench views">
        <button type="button" aria-pressed={tab === 'editor'} onClick={() => navigate('editor')}><MousePointer2 size={16}/> Schematic</button>
        <button type="button" aria-pressed={tab === 'instruments'} onClick={() => navigate('instruments')}><Waves size={16}/> Instruments</button>
        {analysis && <button type="button" onClick={() => navigate('analysis')}>SPICE settings</button>}
        <select className={styles.layoutControl} aria-label="Workspace layout" title="Workspace layout" value={layout} onChange={(event) => setLayout(event.target.value as typeof layout)}><option value="tabs">Tabs</option><option value="stacked">Stacked</option><option value="split">Side by side</option></select>
      </div>
      <div className={`${styles.toolbarGroup} ${styles.toolbarFiles}`} role="group" aria-label="Circuit files">
        <button type="button" disabled={!ready || capturing} onClick={() => saveCircuit(false)} aria-label="Save" title="Save in this browser"><Save size={15} aria-hidden="true"/><span className={styles.fileLabel}>Save</span></button>
        <button type="button" disabled={!ready || capturing} onClick={() => saveCircuit(true)} aria-label="Export" title="Export circuit file"><Download size={15} aria-hidden="true"/><span className={styles.fileLabel}>Export</span></button>
        {(analysis?.challengeSlug || fillWindow) && <button type="button" disabled={!ready || capturing} onClick={openCircuitContribution} aria-label={analysis?.challengeSlug ? 'Share circuit' : 'Propose a question with this circuit'} title={analysis?.challengeSlug ? 'Share circuit' : 'Propose a question with this circuit'}>
          <Share2 size={15} aria-hidden="true" /><span className={styles.fileLabel}>{analysis?.challengeSlug ? 'Share circuit' : 'Propose a question with this circuit'}</span>
        </button>}
        <button type="button" disabled={!ready || capturing} onClick={() => inputRef.current?.click()} aria-label="Open" title="Open circuit file"><FolderOpen size={15} aria-hidden="true"/><span className={styles.fileLabel}>Open</span></button>
        <button type="button" disabled={!ready || capturing} onClick={restoreStarter} aria-label="Restore starter" title="Restore starter circuit"><RotateCcw size={15} aria-hidden="true"/><span className={styles.fileLabel}>Restore starter</span></button>
      </div>
      <input ref={inputRef} type="file" accept=".txt,.circuitjs,.xml" hidden onChange={async (event) => {
        const file = event.target.files?.[0]; if (!file) return;
        try { if (file.size > 2_000_000) throw new Error('Choose a circuit smaller than 2 MB.'); const text = neutralCircuitJsPresentation(validateCircuitJsText(await file.text())); updateProbes([]); setPayload(null); previousElementsRef.current = []; settingsRef.current = { ...settingsRef.current, models: {}, sourceOverrides: {}, acSource: undefined, dcSource: undefined }; setAnalysisSettings(settingsRef.current); apiRef.current?.importCircuit(text, false); apiRef.current?.setSimRunning(true); setError(null); setStatus('Circuit imported.'); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Import failed.'); } event.target.value = '';
      }}/>
    </div>
    {numericAnswer && <PracticeAnswer slug={storageKey} solution={numericAnswer} open={answerOpen} focusOnOpen/>}
    {shareError && <p className={`${styles.error} ${styles.shareError}`} role="alert">{shareError}</p>}
    {analysis?.judge && <div className={styles.gradeFeedback} ref={setGradeFeedback}/>}
    {analysis && !analysis.judge && Boolean(designChecks?.length) && <DesignCheckPanel feedback={shownDesignCheck} onRetrySave={retryDesignCheckSave}/>}
    {updatedStarter && <div className={styles.starterNotice}><span>An updated starter is available. Your saved circuit is open.</span><button type="button" disabled={!ready || capturing} onClick={restoreStarter}>Load updated starter</button><button type="button" onClick={() => setUpdatedStarter(false)}>Keep my circuit</button></div>}
    {modelNote && <details className={styles.wiringSteps}><summary>Model notes</summary><p>{modelNote}</p></details>}
    {wiringInstructions && <details className={styles.wiringSteps} open><summary>Wiring guide</summary><p>Connect the supplied parts to build the starter circuit.</p><ol>{wiringInstructions.map((step) => <li key={step}>{step}</li>)}</ol></details>}
    <div ref={bodyRef} className={styles.workspaceBody} data-layout={instrumentMaximized ? 'tabs' : layout} data-instrument-maximized={instrumentMaximized || undefined} style={{ "--editor-percent": `${editorPercent}%` } as CSSProperties}>
    <div ref={editorRef} className={styles.editorPane} hidden={instrumentMaximized || (layout === 'tabs' && tab !== 'editor')}>
      <KiCadSymbolPalette disabled={!ready || capturing} onAdd={(nativeType) => {
        changeMode('edit');
        apiRef.current?.addElement(nativeType);
        iframeRef.current?.contentWindow?.focus();
        setStatus('Click and drag in the schematic to place the component. Escape cancels placement.');
      }}/>
      {elements.some((element) => element.getType() === 'AnalogSwitchElm') && <details className={styles.wiringSteps}><summary>Analog switch controls</summary><p>Drive CTRL with a clock or a logic input. To test both states manually, run the simulation and click the logic input’s L/H label. The contacts close at the threshold voltage or higher and open below it. Double-click the switch to change its threshold or select Normally closed to reverse its response.</p></details>}
      <div className={styles.tools}>
        <button type="button" disabled={!ready} onClick={() => { changeMode('edit'); apiRef.current?.startWire(); iframeRef.current?.contentWindow?.focus(); setStatus('Click a terminal, then click to route the wire. Escape finishes.'); }}>Wire</button>
        <button type="button" aria-pressed={mode === 'edit'} onClick={() => {
          changeMode('edit');
          setStatus('Edit mode. Select or drag components in the schematic.');
        }}><MousePointer2 size={15}/> Edit</button>
        <button type="button" disabled={!ready || capturing} aria-pressed={mode === 'voltage'} onClick={() => changeMode('voltage')}><Radio size={15}/> Voltage probe</button>
        <button type="button" disabled={!ready || capturing} aria-pressed={mode === 'current'} onClick={() => changeMode('current')}><Radio size={15}/> Current probe</button>
        <button type="button" aria-expanded={labelEditor} disabled={!ready || capturing} onClick={() => setLabelEditor(value => !value)}>Net label</button>
        <label className={styles.schematicTheme}>Paper<select aria-label="Schematic theme" value={schematicTheme} onChange={event => { const next = event.target.value as typeof schematicTheme; setSchematicTheme(next); try { localStorage.setItem('anacode:workbench-layout', JSON.stringify({ editorPercent, editorHeight, probeHeight, schematicTheme: next })); } catch { /* Optional preference. */ } }}><option value="follow">Follow site</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
      </div>
      {labelEditor && <form className={styles.netLabelEditor} onSubmit={event => { event.preventDefault(); const name = netName.trim(); if (!/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(name)) { setError('Use a net name starting with a letter, up to 32 letters, digits or underscores.'); return; } changeMode('edit'); const issue = apiRef.current?.addNetLabel?.(name, netStyle); if (issue) { setError(issue); return; } iframeRef.current?.contentWindow?.focus(); setLabelEditor(false); setError(null); setStatus('Place the label on a wire endpoint or terminal. Equal names connect electrically throughout this circuit.'); }}><label>Net name<input aria-label="Global net name" value={netName} onChange={event => setNetName(event.target.value)} maxLength={32} placeholder="VREF" required/></label><label>Style<select aria-label="Net label style" value={netStyle} onChange={event => setNetStyle(event.target.value as typeof netStyle)}><option value="plain">Tag</option><option value="flag">Flag</option></select></label><button type="submit">Place label</button><button type="button" onClick={() => setLabelEditor(false)}>Cancel</button></form>}
      <div className={styles.frameWrap} data-schematic-theme={schematicTheme} data-editor-ready={ready} style={{ height: editorHeight }}>
        <iframe ref={iframeRef} className={styles.frame} title="CircuitJS schematic editor" src="/embedded/circuitjs/circuitjs.html?running=false&hideSidebar=true&hideInfoBox=true&usResistors=true&cct=%24%204%200.000001%2010%2050%205%2050%205e-11" allow="clipboard-read; clipboard-write"/>
        {nativeApi && <SchematicProbeOverlay api={apiRef} frame={iframeRef} probes={probes} disabled={capturing} onChange={updateProbes} onMessage={setStatus} selectedProbeIds={selectedProbeIds} onSelectProbe={selectProbe}/>}
      </div>
      <div className={styles.editorFooter}><span className={styles.toolHint}>{mode === 'edit' ? 'W: wire · drag text: move · double-click: edit · R: rotate · X/Y: mirror · Ctrl/⌘ + scroll: zoom' : 'Place the probe tip on a wire or terminal · repeat for more channels · Esc: finish'}</span></div>
      <WorkspaceDivider label="Resize schematic height" orientation="horizontal" value={editorHeight} minimum={300} maximum={1200} defaultValue={640} step={30} onChange={value => { setEditorHeight(value); persistLayout({ editorHeight: value }); }} onActive={setResizing} className={styles.horizontalDivider}/>
      <ReusableBlockLibrary api={nativeApi} challengeSlug={analysis?.challengeSlug} onCircuitChange={() => { setPayload(null); setSpicePayload(null); setStatus('Block selected. Place it in the schematic and connect its terminals.'); }}/>
    </div>
    {layout === 'split' && !instrumentMaximized && <WorkspaceDivider label="Resize schematic and instruments" orientation="vertical" value={editorPercent} minimum={30} maximum={75} defaultValue={56} unitsPerPixel={() => 100 / (bodyRef.current?.clientWidth || 1000)} onChange={value => { setEditorPercent(value); persistLayout({ editorPercent: value }); }} onActive={setResizing} className={styles.verticalDivider}/>}
    <div ref={measurementRef} className={styles.measurementPane} hidden={!instrumentMaximized && layout === 'tabs' && tab !== 'instruments'}>
    {analysis && <fieldset className={styles.analysisRunner} disabled={!ready || capturing || spiceRunning}>
      <NativeAnalysisControls key={spiceRunRequest} api={nativeApi} settings={{ ...analysisSettings, duration: Number(duration), samples: Number(samples) }} onChange={changeAnalysis} onApplySource={applySource} section="analysis" action={<button type="button" className={styles.capture} disabled={!ready || capturing || spiceRunning} onClick={runAnalysis}><Play size={14}/>{spiceRunning ? 'Running analysis…' : analysisAction}</button>}/>
    </fieldset>}
    <details className={styles.timeCaptureControls} open={analysisSettings.type === 'transient' || timeControlsOpen} onToggle={event => setTimeControlsOpen(event.currentTarget.open)}>
    <summary hidden={analysisSettings.type === 'transient' || resultSource === 'circuit'}>Time capture · Oscilloscope, FFT &amp; logic</summary>
    <div className={styles.recordControls}>
      <label>Duration (s)<input aria-label="Capture duration in seconds" disabled={live || capturing || spiceRunning} type="number" min="0.000000001" max="10" step="any" value={duration} onChange={event => setDuration(event.target.value)}/></label>
      <label>Samples / probe<select aria-label="Capture target samples" disabled={live || capturing || spiceRunning} value={samples} onChange={event => setSamples(event.target.value)}>{[...new Set([...ACQUISITION_SAMPLE_OPTIONS, Number(samples)])].sort((a,b)=>a-b).map(count=><option key={count} value={count}>{count.toLocaleString('en-US')}</option>)}</select></label>
      <button type="button" disabled={!ready || live || capturing || spiceRunning || Number(duration) + (analysisSettings.settleDuration ?? 0) >= 10 || (resultSource==='spice' && (!spiceLinked || displayedPayload?.analysis !== 'transient'))} title={resultSource==='spice' && !spiceLinked ? 'Edit the duration in your separate solver source to extend that run.' : 'Acquire a longer record with the same engine'} onClick={() => recordWithSettings({duration: Math.min(10-(analysisSettings.settleDuration??0),Number(duration)*2),samples:Math.min(MAX_ACQUISITION_SAMPLES,Number(samples)*2)})}>2× longer</button>
      <small>{resultSource==='spice' && !spiceLinked ? 'Edit the separate deck’s duration and sample interval in Advanced solver source.' : `${enabledProbeCount} enabled probes · ${formatEngineering(Number(duration),'s')} record`}</small>
      {resultSource === 'circuit' && enabledProbeCount > 0 && Number(samples) > captureCapacity && <small>With {enabledProbeCount} probes, capture can store up to {captureCapacity.toLocaleString()} samples per probe.</small>}
    </div>
    <div className={styles.captureBar}>
      <button type="button" className={styles.liveButton} aria-pressed={live} disabled={!ready || capturing || spiceRunning || !probes.some((probe) => probe.enabled)} onClick={() => { if (live) stopLive(); else startLive(); }}>{live ? 'Freeze measurements' : 'Start live measurements'}</button>
      {live && <output className={styles.liveStatus} aria-label="Live acquisition status">Live · {liveDepth.toLocaleString()} samples</output>}
      <button className={styles.capture} type="button" disabled={!ready || capturing || spiceRunning || live || !probes.some((probe) => probe.enabled)} onClick={() => void capture()}><Waves size={17}/>{capturing ? 'Capturing… ' + captureProgress + '%' : 'Capture all probes'}</button>
      {capturing && <button type="button" onClick={() => cancelCaptureRef.current?.()}>Cancel</button>}
      <details className={styles.acquisitionOptions}><summary>Acquisition options</summary><div>
        <label>Start<select aria-label="Capture start" disabled={capturing || live} value={captureOrigin} onChange={event => setCaptureOrigin(event.target.value as typeof captureOrigin)}><option value="restart">Time zero</option><option value="continue">Current state</option></select></label>
        <label>Live mode<select aria-label="Live acquisition mode" disabled={capturing || live} value={liveMode} onChange={event => setLiveMode(event.target.value as typeof liveMode)}><option value="record">One record</option><option value="continuous">Continuous</option></select></label>
        <label>Settle before capture (s)<input aria-label="Capture settling time in seconds" type="number" min="0" max="10" step="any" disabled={capturing || live || spiceRunning} value={analysisSettings.settleDuration ?? 0} onChange={event => changeAnalysis({ ...settingsRef.current, settleDuration: Number(event.target.value) })}/></label>
        <small>Settling advances the real solver before a finite capture. Live measurements retain their full history.</small>
      </div></details>
    </div>
    </details>
    <div ref={instrumentRef} className={styles.instruments}>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {(spicePayload || analysisSettings.type === 'ac-sweep' || analysisSettings.type === 'dc-sweep') && <div className={styles.sourceSwitch} role="group" aria-label="Analysis displays"><button type="button" aria-pressed={resultSource === 'circuit'} onClick={() => { setResultSource('circuit'); setTimeControlsOpen(true); }}>Circuit probes</button><button type="button" aria-pressed={resultSource === 'spice'} onClick={() => { setResultSource('spice'); setTimeControlsOpen(false); }}>{analysisSettings.type === 'ac-sweep' || spicePayload?.analysis === 'ac' ? 'AC sweep' : analysisSettings.type === 'dc-sweep' || spicePayload?.analysis === 'dc-sweep' ? 'DC sweep' : 'SPICE response'}</button></div>}
      {displayedPayload && <div className={styles.resultHeading} role="status"><h2>{resultName(displayedPayload)}</h2><span>{displayedPayload.engine === 'circuitjs1' ? 'Circuit probes' : 'SPICE'} · {displayedPayload.x.length ? `${displayedPayload.x.length.toLocaleString()} points` : `${displayedPayload.operatingPoint.length} readings`}</span>{displayedPayload.analysis === 'transient' && analysisSettings.type !== 'transient' && <small>Choose “{analysisAction}” above to show its response.</small>}</div>}
      {displayedPayload && displayedPayload.warnings.map((warning) => <p className={styles.note} key={warning}>{warning}</p>)}
      {displayedPayload ? <ScopeResult payload={displayedPayload} preferredInstrument={preferredInstrument === 'dc' ? 'dc' : 'scope'} recordDuration={Number(duration)+(analysisSettings.settleDuration??0)} onMaximizedChange={setInstrumentMaximized} view={instrumentView} onViewChange={setInstrumentView} fftQuality={fftQuality} onFftQualityChange={resultSource==='spice' && !spiceLinked ? undefined : changeFftQuality} fftBusy={capturing||spiceRunning} fftLength={fftLength} onFftLengthChange={setFftLength} selectedTraceIds={resultSource==='spice' ? selectedSpiceTraceIds.length ? selectedSpiceTraceIds : selectedTraceId ? [selectedTraceId] : [] : selectedProbeIds} selectedTraceId={selectedTraceId} onSelectTrace={selectTrace} onRequestCapture={resultSource==='spice' && !spiceLinked ? undefined : requestFftCapture}/> : <div className={styles.empty}><Waves size={30}/><strong>{spiceRunning ? 'Simulating the current circuit…' : resultSource === 'spice' ? analysisAction : 'Watch your circuit respond'}</strong><p>{resultSource === 'spice' ? analysisSettings.type === 'ac-sweep' ? 'Run the AC sweep above. Bode magnitude and phase will appear here.' : analysisSettings.type === 'dc-sweep' ? 'Run the DC sweep above. The source-to-output transfer curve will appear here.' : 'Run the selected analysis above to display its results here.' : 'Set Duration and Samples / probe above, then capture all enabled probes together. Scope, FFT and logic use that same measured record.'}</p></div>}</div>
    {analysis && <div ref={analysisRef} className={styles.analysisPane}>
      <SimulationConsole {...analysis} prepareCircuit={prepareCircuit} prepareGrading={analysis.judge ? prepareGrading : undefined} onResult={acceptSpiceResult} onRunningChange={setSpiceRunning} onError={setError} runRequest={spiceRunRequest} runRequestSource="schematic" hideWaveforms compact getCurrentInvalidationKey={currentInvalidationKey} invalidationKey={JSON.stringify([nativeApi?.getCircuitRevision?.() ?? circuitVersion, analysisSettings, duration, samples])}
        gradePlacement={analysis.judge ? { action: gradeAction, feedback: gradeFeedback, disabled: !ready || capturing } : undefined}
        schematicCheck={schematicCheck}
        settingsSlot={<NativeAnalysisControls api={nativeApi} settings={{ ...analysisSettings, duration: Number(duration), samples: Number(samples) }} onChange={setAnalysisSettings} onApplySource={applySource} section="sources"/>}/>
      {modelNotes.map(note => <p className={styles.note} key={note}>{note}</p>)}
    </div>}
    <details ref={probeDetailsRef} className={styles.probeDetails}><summary>Probes &amp; capture settings <span>{probes.length} channels · {Number(samples).toLocaleString('en-US')} samples</span></summary>
    <div className={styles.probeScroll} style={{ height: probeHeight }}>
    <div className={styles.probePanel}>
      <div className={styles.probeHeading}><strong>Probes <span>{probes.length}/{MAX_CIRCUITJS_PROBES}</span></strong><span>Every electrical node is available, including unlabeled junctions.</span></div>
      <div className={styles.addRow}>
        <label>Node voltage <select aria-label="Node voltage probe" value={selectedNode} onChange={(event) => setSelectedNode(event.target.value)}><option value="">Choose any node…</option>{nodes.map((node) => <option key={node.id} value={node.id}>{node.name}</option>)}</select></label>
        <button type="button" disabled={!ready || selectedNode === '' || capturing} onClick={() => { const node = nodes.find((node) => node.id === Number(selectedNode)); if (node) addProbe(node.element, node.post, 'voltage', `V(${node.name.includes('·') ? `node ${node.id}` : node.name})`); }}>Add voltage</button>
        <label>Branch current <select aria-label="Component current probe" value={selectedCurrent} onChange={(event) => setSelectedCurrent(event.target.value)}><option value="">Choose component…</option>{elements.map((element, index) => supportsCircuitJsCurrent(element) ? <option key={circuitJsElementName(element, index)} value={index}>{circuitJsElementName(element, index)}</option> : null)}</select></label>
        <button type="button" disabled={!ready || selectedCurrent === '' || capturing} onClick={() => { const element = elements[Number(selectedCurrent)]; if (element) addProbe(element, 0, 'current'); }}>Add current</button>
      </div>
      <div className={styles.probes}>{probes.map((probe, index) => <div className={styles.probe} key={probe.id} style={{ borderColor: `${probe.color}70` }}>
        <input type="checkbox" aria-label={`Enable ${probe.name}`} checked={probe.enabled} disabled={capturing} onChange={(event) => updateProbes(probes.map((entry) => entry.id === probe.id ? { ...entry, enabled: event.target.checked } : entry))}/>
        <button type="button" aria-label={`Select probe ${index + 1} ${probe.name}`} aria-pressed={selectedProbeIds.includes(probe.id)} style={{ color: probe.color }} onClick={event => selectProbe(probe.id,event.ctrlKey||event.metaKey)}>{index + 1}</button>
        <details className={styles.probeColor}><summary aria-label={`Probe ${index + 1} color`} style={{ color: probe.color }}>●</summary><InlineColorPicker label={`Probe ${index + 1} color`} value={probe.color} onChange={color => updateProbes(probes.map(entry => entry.id === probe.id ? { ...entry, color } : entry))}/></details>
        <input aria-label={`Probe ${index + 1} name`} value={probe.name} maxLength={80} onChange={(event) => updateProbes(probes.map((entry) => entry.id === probe.id ? { ...entry, name: event.target.value } : entry))}/>
        <output>{Number.isFinite(values[probe.id]) ? values[probe.id].toPrecision(4) : '—'} {probe.kind === 'current' ? 'A' : 'V'}</output>
        <button type="button" aria-label={`Remove ${probe.name}`} disabled={capturing} onClick={() => updateProbes(probes.filter((entry) => entry.id !== probe.id))}><Trash2 size={14}/></button>
      </div>)}</div>
    </div>
    </div>
    <WorkspaceDivider label="Resize probe settings" orientation="horizontal" value={probeHeight} minimum={120} maximum={600} defaultValue={210} step={20} onChange={value => { setProbeHeight(value); persistLayout({ probeHeight: value }); }} onActive={setResizing} className={styles.horizontalDivider}/>
    </details>
    <p className={styles.status} role="status">{status}</p>
    </div>
    </div>
  </section>;
}
