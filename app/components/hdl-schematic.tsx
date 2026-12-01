"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import { ReactFlow, Background, BaseEdge, Controls, Handle, Position, getSmoothStepPath, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react';
import { createSmartEdge, SmartEdgeProvider } from '@tisoap/react-flow-smart-edge';
import { ChevronRight, CircuitBoard, Plus } from 'lucide-react';
import '@xyflow/react/dist/style.css';
import { netlistGraph, schematicPinY, yosysModuleLabel, type SchematicNodeData, type YosysNetlist } from '../../lib/hdl-netlist';
import styles from './hdl-schematic.module.css';

type View = { name: string; type: string };
type RenderNode = Node<SchematicNodeData & { openInstance?: () => void }, 'device'>;
type RenderEdge = Edge<ReturnType<typeof netlistGraph>['edges'][number]['data']>;
type Elaborated = { netlist: YosysNetlist; source: string; top: string; revision: number };

function Device({ data }: NodeProps<RenderNode>) {
  const { shape, caption, glyph, inverted, negativeClock, label, kind, width, height, inputs, outputs, openInstance } = data;
  const port = shape === 'input' || shape === 'output' || shape === 'inout';
  const box = shape === 'module' || shape === 'cell' || shape === 'register' || shape === 'latch';
  const select = shape === 'mux' ? inputs.find(pin => pin.name === 'S') : undefined;
  const left = inputs.filter(pin => pin !== select);
  const cx = width / 2;
  const cy = height / 2;
  const leftY = (index: number) => schematicPinY(data, index, left.length, 'input');
  const rightY = (index: number) => schematicPinY(data, index, outputs.length, 'output');
  const boxPath = `M${15 - cx} ${1 - cy}H${cx - 15}V${cy - 1}H${15 - cx}Z`;
  const body = {
    and: 'M-19 -15H0A15 15 0 0 1 0 15H-19Z',
    or: 'M-20 -15C-2 -15 10 -11 19 0C10 11 -2 15 -20 15Q-7 0 -20 -15Z',
    xor: 'M-18 -15C-2 -15 10 -11 19 0C10 11 -2 15 -18 15Q-5 0 -18 -15Z',
    not: 'M-17 -15L19 0L-17 15Z',
    buffer: 'M-17 -15L19 0L-17 15Z',
    operator: 'M-21 -16H-4L21 0L-4 16H-21Z',
    mux: 'M-19 -17L18 -8V8L-19 17Z',
    register: boxPath,
    latch: boxPath,
    module: boxPath,
    cell: boxPath,
    input: `M${4 - cx} -10H${cx - 19}L${cx - 9} 0L${cx - 19} 10H${4 - cx}Z`,
    output: `M${9 - cx} -10H${cx - 14}L${cx - 4} 0L${cx - 14} 10H${9 - cx}Z`,
    inout: `M${4 - cx} 0L${14 - cx} -10H${cx - 19}L${cx - 9} 0L${cx - 19} 10H${14 - cx}Z`,
    constant: 'M-17 0L-9 -9H9L17 0L9 9H-9Z',
  }[shape];
  const bubbleX = shape === 'and' ? 18 : 22;
  const clock = (name: string) => shape === 'register' && /^(CLK|C)$/.test(name);

  return <div className={styles.device} style={{ width, height }} data-symbol={shape} title={`${caption || kind} · ${label}${kind.startsWith('$') ? ` · ${kind}` : ''}`}>
    <svg className={styles.symbol} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {left.map((pin, index) => <path key={pin.name} data-bus={pin.width > 1} data-pin={`in:${pin.name}`} className={styles.lead} d={shape === 'inout' ? `M${width - 19} ${leftY(index)}H${width + 2}` : `M-2 ${leftY(index)}H${cx}`} />)}
      {outputs.map((pin, index) => <path key={pin.name} data-bus={pin.width > 1} data-pin={`out:${pin.name}`} className={styles.lead} d={`M${port ? width - 19 : inverted ? cx + bubbleX : cx} ${rightY(index)}H${width + 2}`} />)}
      {select && <path className={styles.lead} data-pin="in:S" d={`M${cx} ${cy + 10}V${height + 2}`} data-bus={select.width > 1} />}
      <g transform={`translate(${cx} ${cy})`}>
        <path d={body} className={styles.body} />
        {shape === 'xor' && <path d="M-24 -15Q-11 0 -24 15" className={styles.detail} />}
        {inverted && <circle cx={bubbleX} cy="0" r="3" className={styles.body} />}
      </g>
      {left.map((pin, index) => clock(pin.name) && <g key={pin.name}>
        <path d={`M15 ${leftY(index) - 4}L21 ${leftY(index)}L15 ${leftY(index) + 4}`} className={styles.detail} />
        {negativeClock && <circle cx="12" cy={leftY(index)} r="3" className={styles.body} />}
      </g>)}
    </svg>
    {port || shape === 'constant'
      ? <span className={styles.terminalName}>{label} {caption.startsWith('[') && <span>{caption}</span>}</span>
      : <><span className={box ? styles.boxCaption : styles.symbolCaption}>{shape === 'module' ? label : caption}</span>{glyph && <strong className={styles.glyph}>{glyph}</strong>}</>}
    {shape === 'module' && <span className={styles.moduleType}>{caption}</span>}
    {kind.startsWith('$') && <span className={styles.visuallyHidden}>{kind}</span>}
    {left.map((pin, index) => <span key={`in:${pin.name}`}>
      {!port && (box || shape === 'mux' || shape === 'operator') && <span title={pin.name + pin.range} className={styles.inputLabel} style={{ top: leftY(index) }}>{shape === 'mux' && (pin.name === 'A' || pin.name === 'B') ? (pin.name === 'A' ? '0' : '1') : pin.name}{box && pin.range}</span>}
      <Handle id={`in:${pin.name}`} type="target" className={styles.handle} position={shape === 'inout' ? Position.Right : Position.Left} style={{ top: leftY(index) }} />
    </span>)}
    {outputs.map((pin, index) => <span key={`out:${pin.name}`}>
      {box && <span title={pin.name + pin.range} className={styles.outputLabel} style={{ top: rightY(index) }}>{pin.name}{pin.range}</span>}
      <Handle id={`out:${pin.name}`} type="source" className={styles.handle} position={Position.Right} style={{ top: rightY(index) }} />
    </span>)}
    {select && <><span className={styles.selectLabel} style={{ top: cy + 14 }}>S</span><Handle id="in:S" type="target" className={styles.handle} position={Position.Bottom} style={{ left: cx }} /></>}
    {openInstance && <button type="button" className={`nodrag nopan ${styles.openInstance}`} onClick={openInstance} aria-label={`Open instance ${label}`} title={`Open instance ${label}`}><Plus size={13} aria-hidden="true" /></button>}
  </div>;
}

const nodeTypes = { device: Device };
function ChannelWire({ data, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, ...edge }: EdgeProps<RenderEdge>) {
  const channel = data?.channel;
  const [path, labelX, labelY] = getSmoothStepPath({
    sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition,
    centerX: channel?.x, offset: 0, borderRadius: channel?.shared ? 0 : 4,
  });
  return <>
    <BaseEdge path={path} style={edge.style} interactionWidth={edge.interactionWidth}
      label={edge.label} labelX={labelX} labelY={labelY} labelStyle={edge.labelStyle}
      labelBgStyle={edge.labelBgStyle} labelBgPadding={edge.labelBgPadding} labelBgBorderRadius={edge.labelBgBorderRadius} />
    {channel?.junctions.map(y => <circle key={y} data-net-junction cx={channel.x} cy={y} r={2.7} fill={edge.style?.stroke} pointerEvents="none" aria-hidden="true" />)}
  </>;
}

const edgeTypes = { channelWire: ChannelWire, schematicWire: createSmartEdge('smoothstep', { hops: { radius: 4, borderRadius: 4 } }) };
const routing = { gridRatio: 8, nodePadding: 12, routeOnlyWhenBlocked: false };
const fitViewOptions = { padding: 0.16, maxZoom: 1.2 };

export function HdlSchematic({ design }: { design: string }) {
  const [top, setTop] = useState('top_module');
  const [history, setHistory] = useState<View[]>([]);
  const [result, setResult] = useState<Elaborated | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState('');
  const [activeNet, setActiveNet] = useState<RenderEdge['data']>();
  const workerRef = useRef<Worker | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    workerRef.current?.terminate();
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  function stop() {
    workerRef.current?.terminate();
    workerRef.current = null;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    setBusy(false);
  }

  function elaborate() {
    const selectedTop = top.trim();
    if (!/^[_a-zA-Z][_a-zA-Z0-9$]*$/.test(selectedTop)) {
      setStatus('Enter a valid top module name.');
      return;
    }
    stop();
    setLog('');
    let worker: Worker;
    try {
      worker = new Worker('/hdl/elaborate.worker.js', { type: 'module' });
    } catch {
      setStatus('Yosys could not start. Reload and try again.');
      return;
    }
    workerRef.current = worker;
    setBusy(true);
    setStatus('Loading Yosys…');
    timerRef.current = setTimeout(() => {
      stop();
      setStatus('Elaboration stopped after 60 seconds. Check design size and generate loops.');
    }, 60000);
    worker.onerror = () => {
      stop();
      setStatus('Yosys could not start. Reload and try again.');
    };
    worker.onmessage = ({ data }) => {
      if (workerRef.current !== worker) return;
      if (data.type === 'stage') setStatus(data.stage);
      if (data.type === 'error') {
        stop();
        setStatus('Elaboration failed. See compiler diagnostics.');
        setLog(data.error);
      }
      if (data.type === 'result') {
        stop();
        setResult(previous => ({ netlist: data.netlist, source: design, top: selectedTop, revision: (previous?.revision ?? 0) + 1 }));
        setHistory([{ name: selectedTop, type: selectedTop }]);
        setActiveNet(undefined);
        setLog(data.log);
        setStatus('Elaborated with Yosys · RTL');
      }
    };
    worker.postMessage({ design, top: selectedTop });
  }

  const current = history.at(-1);
  const definitions = result?.netlist.modules;
  const definition = current && definitions && Object.hasOwn(definitions, current.type) ? definitions[current.type] : undefined;
  const graph = useMemo(() => {
    try {
      return definition && definitions ? { ...netlistGraph(definition, definitions), error: '' } : null;
    } catch (error) {
      return { nodes: [], edges: [], error: error instanceof Error ? error.message : String(error) };
    }
  }, [definition, definitions]);

  function openInstance(name: string, type?: string) {
    if (!type) return;
    setHistory(path => [...path, { name, type }]);
    setActiveNet(undefined);
  }

  const instances = definition && definitions
    ? Object.entries(definition.cells).filter(([, cell]) => Object.hasOwn(definitions, cell.type))
    : [];
  const nodes = graph?.nodes.map(node => ({
    ...node,
    width: node.data.width,
    height: node.data.height,
    measured: { width: node.data.width, height: node.data.height },
    data: node.data.moduleType ? { ...node.data, openInstance: () => openInstance(node.data.label, node.data.moduleType) } : node.data,
  }));
  const highlightedBits = new Set(activeNet?.bits);
  const edges = graph?.edges.map(edge => {
    const highlighted = edge.data.bits.some(bit => highlightedBits.has(bit));
    const bits = `${edge.data.width} ${edge.data.width === 1 ? 'bit' : 'bits'}`;
    return {
      ...edge,
      type: edge.data.channel === undefined ? 'schematicWire' : 'channelWire',
      interactionWidth: 8,
      ariaLabel: `${edge.data.name ?? 'Internal net'}, ${bits}`,
      className: activeNet && !highlighted ? styles.unselectedEdge : undefined,
      style: { stroke: highlighted ? 'var(--blue)' : 'var(--hdl-net)', strokeWidth: edge.data.width > 1 ? 2.35 : 1.35 },
      labelStyle: { fill: 'var(--ink)', fontFamily: 'var(--font-geist-mono), monospace', fontSize: 8 },
      labelBgStyle: { fill: 'var(--hdl-paper)', stroke: 'var(--line-strong)', strokeWidth: 0.7 },
      labelBgPadding: [3, 1] as [number, number],
      labelBgBorderRadius: 3,
    };
  });

  return <section aria-label="Elaborated schematic" className={styles.schematic}>
    <form className={styles.toolbar} onSubmit={event => { event.preventDefault(); elaborate(); }}>
      <label>Top module <input value={top} spellCheck={false} onChange={event => setTop(event.target.value)} /></label>
      <button type="submit" disabled={busy}>Elaborate design</button>
      {busy && <button type="button" onClick={() => { stop(); setStatus('Elaboration stopped.'); }}>Stop elaboration</button>}
      <span className={styles.status} role="status">{status}</span>
      {result && (result.source !== design || result.top !== top.trim()) && <span className={styles.stale}>Design changed. Elaborate again.</span>}
    </form>
    {current && <div className={styles.hierarchy}>
      <nav aria-label="Schematic hierarchy" className={styles.breadcrumbs}>
        {history.map((step, index) => <span key={JSON.stringify(history.slice(0, index + 1))}>
          {index > 0 && <ChevronRight size={12} aria-hidden="true" />}
          {index === history.length - 1
            ? <span aria-current="location" title={step.type}>{step.name}</span>
            : <button type="button" onClick={() => { setHistory(path => path.slice(0, index + 1)); setActiveNet(undefined); }}>{step.name}</button>}
        </span>)}
      </nav>
      {definition && current.name !== current.type && <span className={styles.moduleName} title={current.type}>{yosysModuleLabel(current.type, definition)}</span>}
      {definitions && instances.length > 0 && <select aria-label="Open schematic instance" value="" onChange={event => {
        const instance = instances.find(([name]) => name === event.target.value);
        if (instance) openInstance(instance[0], instance[1].type);
      }}>
        <option value="" disabled>Open instance…</option>
        {instances.map(([name, cell]) => <option key={name} value={name}>{name} · {yosysModuleLabel(cell.type, definitions[cell.type])}</option>)}
      </select>}
    </div>}
    <div className={styles.canvas}>
      {graph && !graph.error && nodes ? <SmartEdgeProvider key={`${result?.revision}/${JSON.stringify(history)}`} nodes={nodes} options={routing}>
        <ReactFlow<RenderNode, RenderEdge>
          nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
          nodesConnectable={false} nodesDraggable={false} elementsSelectable={false}
          fitView fitViewOptions={fitViewOptions} minZoom={0.04} maxZoom={3}
          onNodeDoubleClick={(_, node) => openInstance(node.data.label, node.data.moduleType)}
          onEdgeClick={(_, edge) => setActiveNet(edge.data === activeNet ? undefined : edge.data)}
          onPaneClick={() => setActiveNet(undefined)}
        >
          <Background color="var(--line-strong)" gap={16} size={1} />
          <Controls showInteractive={false} />
          {activeNet && <div className={styles.netReadout} aria-live="polite">{activeNet.name ?? 'Internal net'} <span>{activeNet.width} {activeNet.width === 1 ? 'bit' : 'bits'}</span></div>}
        </ReactFlow>
      </SmartEdgeProvider> : <div className={styles.empty}>
        <CircuitBoard size={27} strokeWidth={1.3} aria-hidden="true" />
        {graph?.error ? <p role="alert">{graph.error}</p> : <p>Elaborate the design to see its ports, logic and module instances.</p>}
      </div>}
    </div>
    <details className={styles.diagnostics}>
      <summary>Compiler diagnostics</summary>
      <p>Yosys elaborates synthesizable Verilog and SystemVerilog locally. The diagram shows device-independent logic before FPGA placement and routing.</p>
      {log && <pre>{log}</pre>}
    </details>
  </section>;
}
