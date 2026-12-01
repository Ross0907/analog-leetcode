"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import { ReactFlow, BaseEdge, Controls, Handle, Position, getSmoothStepPath, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react';
import { createSmartEdge, SmartEdgeProvider } from '@tisoap/react-flow-smart-edge';
import { ChevronRight, CircuitBoard, Plus } from 'lucide-react';
import '@xyflow/react/dist/style.css';
import { netlistGraph, schematicPinX, schematicPinY, yosysModuleLabel, type SchematicNodeData, type YosysNetlist } from '../../lib/hdl-netlist';
import styles from './hdl-schematic.module.css';

type View = { name: string; type: string };
type RenderNode = Node<SchematicNodeData & { openInstance?: () => void }, 'device'>;
type RenderEdge = Edge<ReturnType<typeof netlistGraph>['edges'][number]['data']>;
type Elaborated = { netlist: YosysNetlist; source: string; top: string; revision: number };

function Device({ data }: NodeProps<RenderNode>) {
  const { shape, body, stack, primitive, instance, caption, glyph, inverted, label, kind, width, height, inputs, outputs, openInstance } = data;
  const port = shape === 'input' || shape === 'output' || shape === 'inout';
  const boxed = shape === 'module' || shape === 'cell' || shape === 'register' || shape === 'latch';
  const left = inputs.filter(pin => pin.side === 'left' || pin.side === 'right');
  const top = inputs.filter(pin => pin.side === 'top');
  const bottom = inputs.filter(pin => pin.side === 'bottom');
  const bx = body.x;
  const br = bx + body.width;
  const by = body.y;
  const bb = by + body.height;
  const cx = bx + body.width / 2;
  const cy = by + body.height / 2;
  const outerLeft = port ? 0 : bx - 10;
  const outerRight = port || shape === 'constant' ? width : br + 10;
  const bottomContact = shape === 'mux' ? bb : bb + 10;
  const orBack = 'A19.5714 19.5714 0 0 1';
  const orFront = 'A32.596 32.596 0 0 0';
  const gatePath = {
    and: 'M0 -15H25A15 15 0 0 1 25 15H0Z',
    or: `M0 -15${orBack}0 15H15${orFront}40 0${orFront}15 -15Z`,
    xor: `M5 -15${orBack}5 15H15${orFront}40 0${orFront}15 -15Z`,
    not: 'M0 -12L30 0L0 12Z',
    buffer: 'M0 -12L40 0L0 12Z',
    mux: 'M0 -30L40 -15V15L0 30Z',
  }[shape as 'and' | 'or' | 'xor' | 'not' | 'buffer' | 'mux'];
  const bubbleX = bx + (shape === 'not' ? 34 : 44);
  const terminal = inputs[0] ?? outputs[0];
  const terminalText = label + (terminal?.range ?? '');
  const elide = (value: string, limit = 40) => value.length > limit ? value.slice(0, limit - 1) + '…' : value;
  const pinLabel = (pin: SchematicNodeData['inputs'][number]) => pin.label + (shape === 'register' || shape === 'latch' ? '' : pin.range);

  return <div className={styles.device} style={{ width, height }} data-symbol={shape} data-primitive={primitive} title={`${caption || kind} · ${instance ?? label}`}>
    <svg className={styles.symbol} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {port ? <>
        <path data-geometry="body" className={styles.port} data-bus={terminal.width > 1} transform={`translate(${bx} ${cy})`}
          d={shape === 'inout' ? 'M0 0L4 -7H17L21 0L17 7H4Z' : 'M0 -7H14L21 0L14 7H0Z'} />
        <text x={shape === 'output' ? br + 4 : bx - 4} y={cy} dy="4.4" textAnchor={shape === 'output' ? 'start' : 'end'}>{elide(terminalText, 26)}</text>
      </> : shape === 'constant' ? <>
        <path data-geometry="body" className={styles.detail} d={label === '0' ? `M${cx - 8} ${cy - 4}H${cx + 8}M${cx} ${cy - 4}V${cy}` : `M${cx} ${cy + 4}V${cy - 4}l-4 4m4 -4l4 4`} />
        {label !== '0' && label !== '1' && <text x={cx} y={cy - 4} textAnchor="middle">{label}</text>}
      </> : <>
        {boxed && <>
          {Array.from({ length: stack / 4 }, (_, index) => stack - 4 * index).map(offset =>
            <rect key={offset} x={bx + offset} y={by + offset} width={body.width} height={body.height}
              className={styles.body} data-register-plate={offset} style={{ fill: `color-mix(in srgb, var(--hdl-fill) ${100 - offset * 3}%, black)` }} />)}
          <rect data-geometry="body" x={bx} y={by} width={body.width} height={body.height} className={styles.body} />
        </>}
        {shape === 'operator' && <circle data-geometry="body" className={styles.body} cx={cx} cy={cy} r="20" />}
        {gatePath && <g transform={`translate(${bx} ${cy})`}>
          <path data-geometry="body" d={gatePath} className={styles.body} />
          {shape === 'xor' && <path d={`M0 -15${orBack}0 15`} className={styles.detail} />}
        </g>}
        {inverted && <circle data-inversion className={styles.bubble} cx={bubbleX} cy={cy} r="4" />}
        {glyph && <text className={styles.glyph} x={cx} y={cy} dy="4.4" textAnchor="middle">{glyph}</text>}
        {instance && <text x={boxed || shape === 'mux' ? cx : bx + 2} y={by - 3.6}
          textAnchor={boxed || shape === 'mux' ? 'middle' : 'start'}>{elide(instance)}</text>}
        <text x={boxed ? cx : shape === 'mux' ? cx + 4 : bx + 2}
          y={bb + stack + (shape === 'mux' ? 3.6 : 11.6)}
          textAnchor={boxed ? 'middle' : 'start'}>{elide(primitive || caption)}</text>
      </>}
      {left.map((pin, index) => {
        const y = schematicPinY(data, index, left.length, 'input');
        if (port) {
          const contactX = shape === 'inout' ? outerRight : outerLeft;
          return <path key={pin.name} data-pin={`in:${pin.name}`} className={styles.lead} data-bus={pin.width > 1}
            d={`M${contactX} ${y}h${shape === 'inout' ? -3 : 1}`} />;
        }
        const clock = shape === 'register' && pin.label === 'C';
        const inside = shape === 'module' ? 10 : shape === 'or' || shape === 'xor' ? 4 : 0;
        const inset = pin.inverted ? -6 : inside;
        return <g key={pin.name}>
          <path data-pin={`in:${pin.name}`} className={styles.lead} data-bus={pin.width > 1} d={`M${outerLeft} ${y}H${bx + inset}`} />
          {shape === 'operator' && <path className={styles.detail} d={`M${bx} ${y}l2 ${y < cy ? 1 : -1}`} />}
          {clock && <path className={styles.detail} d={`M${bx} ${y + 3}l7 -3l-7 -3`} />}
          {pin.inverted && <circle className={styles.bubble} cx={bx - 3} cy={y} r="3" />}
          <text className={styles.pinLabel} x={shape === 'register' || shape === 'latch' ? bx + (clock ? 9 : 2) : bx - 2}
            y={y} dy={shape === 'register' || shape === 'latch' ? '3.66667' : '-2.33333'}
            textAnchor={shape === 'register' || shape === 'latch' ? 'start' : 'end'}>{elide(pinLabel(pin), 20)}</text>
          {shape === 'mux' && left.length === 2 && <text className={styles.muxCondition} x={outerLeft - 8} y={y - 2}
            textAnchor="end">{index === 0 ? "S=1'b1" : 'S=default'}</text>}
        </g>;
      })}
      {outputs.map((pin, index) => {
        const y = schematicPinY(data, index, outputs.length, 'output');
        const start = port ? outerRight - (shape === 'inout' ? 3 : 1) : shape === 'constant' ? cx : inverted ? bubbleX + 4 : br - (shape === 'module' ? 10 : 0);
        return <g key={pin.name}>
          <path data-pin={`out:${pin.name}`} className={styles.lead} data-bus={pin.width > 1} d={`M${start} ${y}H${outerRight}`} />
          {!port && shape !== 'constant' && <text className={styles.pinLabel} x={br + (shape === 'register' || shape === 'latch' ? -2 : 2)}
            y={y} dy={shape === 'register' || shape === 'latch' ? '3.66667' : '-2.33333'}
            textAnchor={shape === 'register' || shape === 'latch' ? 'end' : 'start'}>{elide(pinLabel(pin), 20)}</text>}
        </g>;
      })}
      {top.map((pin, index) => {
        const x = schematicPinX(data, index, top.length);
        return <g key={pin.name}>
          <path data-pin={`in:${pin.name}`} className={styles.lead} data-bus={pin.width > 1} d={`M${x} ${by - 10}V${by - (pin.inverted ? 6 : 0)}`} />
          {pin.inverted && <circle className={styles.bubble} cx={x} cy={by - 3} r="3" />}
          <text className={styles.pinLabel} x={x - 3} y={by + 10}>{pinLabel(pin)}</text>
        </g>;
      })}
      {bottom.map((pin, index) => {
        const x = schematicPinX(data, index, bottom.length);
        const y = shape === 'mux' ? bb - 7.5 : cy;
        return <g key={pin.name}>
          <path data-pin={`in:${pin.name}`} className={styles.lead} data-bus={pin.width > 1} d={`M${x} ${y}V${bottomContact}`} />
          <text className={styles.pinLabel} x={x - 2} y={bottomContact + 8} textAnchor="end">{pinLabel(pin)}</text>
        </g>;
      })}
    </svg>
    {left.map((pin, index) => <Handle key={pin.name} id={`in:${pin.name}`} type="target" className={styles.handle}
      position={shape === 'inout' ? Position.Right : Position.Left} style={{ top: schematicPinY(data, index, left.length, 'input') }} />)}
    {outputs.map((pin, index) => <Handle key={pin.name} id={`out:${pin.name}`} type="source" className={styles.handle}
      position={Position.Right} style={{ top: schematicPinY(data, index, outputs.length, 'output'), right: width - outerRight }} />)}
    {top.map((pin, index) => <Handle key={pin.name} id={`in:${pin.name}`} type="target" position={Position.Top} className={styles.handle}
      style={{ left: schematicPinX(data, index, top.length), top: by - 10 }} />)}
    {bottom.map((pin, index) => <Handle key={pin.name} id={`in:${pin.name}`} type="target" position={Position.Bottom} className={styles.handle}
      style={{ left: schematicPinX(data, index, bottom.length), bottom: height - bottomContact }} />)}
    {openInstance && <button type="button" className={`nodrag nopan ${styles.openInstance}`} style={{ left: bx + 3, top: by + 3 }}
      onClick={openInstance} aria-label={`Open instance ${label}`} title={`Open instance ${label}`}><Plus size={14} strokeWidth={2.6} aria-hidden="true" /></button>}
  </div>;
}

const nodeTypes = { device: Device };
function ChannelWire({ data, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, ...edge }: EdgeProps<RenderEdge>) {
  const channel = data?.channel;
  const [path] = getSmoothStepPath({
    sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition,
    centerX: channel?.x, offset: 0, borderRadius: 0,
  });
  return <>
    <BaseEdge path={path} style={edge.style} interactionWidth={edge.interactionWidth} />
    {channel?.junctions.map(y => {
      const size = data && data.width > 1 ? 7 : 5;
      return <rect key={y} data-net-junction x={channel.x - size / 2} y={y - size / 2}
        width={size} height={size} fill={edge.style?.stroke} pointerEvents="none" aria-hidden="true" />;
    })}
  </>;
}

const edgeTypes = { channelWire: ChannelWire, schematicWire: createSmartEdge('smoothstep', { borderRadius: 0 }) };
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
      label: undefined,
      type: edge.data.channel === undefined ? 'schematicWire' : 'channelWire',
      interactionWidth: 8,
      ariaLabel: `${edge.data.name ?? 'Internal net'}, ${bits}`,
      className: activeNet && !highlighted ? styles.unselectedEdge : undefined,
      style: {
        stroke: highlighted ? 'var(--hdl-selected)' : edge.data.width > 1 ? 'var(--hdl-bus)' : 'var(--hdl-net)',
        strokeWidth: edge.data.width > 1 ? 3 : 1,
      },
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
