type LogicBit = number | string;
type Direction = 'input' | 'output' | 'inout';
type Signal = { bits: LogicBit[]; offset?: number; upto?: number; hide_name?: number };
export type NetlistPort = Signal & { direction: Direction };
type YosysCell = {
  type: string;
  parameters?: Record<string, string>;
  port_directions: Record<string, Direction>;
  connections: Record<string, LogicBit[]>;
};
export type YosysModule = {
  attributes?: Record<string, string>;
  ports: Record<string, NetlistPort>;
  cells: Record<string, YosysCell>;
  netnames: Record<string, Signal>;
};
export type YosysNetlist = { modules: Record<string, YosysModule> };

type Gate = 'and' | 'or' | 'xor' | 'not' | 'buffer';
export type SchematicShape = Gate | 'input' | 'output' | 'inout' | 'operator' | 'mux' | 'register' | 'latch' | 'constant' | 'module' | 'cell';
type Symbol = { shape: SchematicShape; caption: string; glyph?: string; inverted?: boolean; negativeClock?: boolean };
type Pin = { name: string; width: number; range: string };
export type SchematicNodeData = Symbol & {
  label: string;
  kind: string;
  width: number;
  height: number;
  inputs: Pin[];
  outputs: Pin[];
  moduleType?: string;
};
type Position = { x: number; y: number };
type SchematicNode = { id: string; type: 'device'; position: Position; data: SchematicNodeData; ariaLabel: string };
type Endpoint = { id: string; name: string; bits: LogicBit[]; direction: Direction };
type Connection = { source: string; sourceHandle: string; target: string; targetHandle: string; bits: LogicBit[] };
type WireChannel = { x: number; shared: boolean; junctions: number[] };
const boxedShapes = new Set<SchematicShape>(['register', 'latch', 'cell', 'module']);

const gates: Record<string, Symbol> = {
  AND: { shape: 'and', caption: 'AND' }, NAND: { shape: 'and', caption: 'NAND', inverted: true },
  OR: { shape: 'or', caption: 'OR' }, NOR: { shape: 'or', caption: 'NOR', inverted: true },
  XOR: { shape: 'xor', caption: 'XOR' }, XNOR: { shape: 'xor', caption: 'XNOR', inverted: true },
  NOT: { shape: 'not', caption: 'NOT', inverted: true }, BUF: { shape: 'buffer', caption: 'Buffer' },
  TBUF: { shape: 'buffer', caption: 'Tri-state buffer' }, TRIBUF: { shape: 'buffer', caption: 'Tri-state buffer' },
  LOGIC_AND: { shape: 'and', caption: 'Logical AND' }, LOGIC_OR: { shape: 'or', caption: 'Logical OR' },
  LOGIC_NOT: { shape: 'not', caption: 'Logical NOT', inverted: true },
  REDUCE_AND: { shape: 'and', caption: 'Reduction AND', glyph: 'Σ' }, REDUCE_OR: { shape: 'or', caption: 'Reduction OR', glyph: 'Σ' },
  REDUCE_BOOL: { shape: 'or', caption: 'Reduction OR', glyph: 'Σ' }, REDUCE_XOR: { shape: 'xor', caption: 'Reduction XOR', glyph: 'Σ' },
  REDUCE_XNOR: { shape: 'xor', caption: 'Reduction XNOR', glyph: 'Σ', inverted: true },
};
const operators: Record<string, [string, string]> = {
  ADD: ['+', 'Adder'], SUB: ['−', 'Subtract'], MUL: ['×', 'Multiply'], DIV: ['÷', 'Divide'], MOD: ['%', 'Remainder'],
  DIVFLOOR: ['⌊÷⌋', 'Floor divide'], MODFLOOR: ['%', 'Floor remainder'], POW: ['xⁿ', 'Power'],
  NEG: ['−', 'Negate'], POS: ['+', 'Positive'], LT: ['<', 'Less than'], LE: ['≤', 'Less than or equal'],
  GT: ['>', 'Greater than'], GE: ['≥', 'Greater than or equal'], EQ: ['=', 'Equal'], NE: ['≠', 'Not equal'],
  EQX: ['≡', 'Case equal'], NEX: ['≢', 'Case not equal'], SHL: ['≪', 'Shift left'], SSHL: ['≪', 'Arithmetic shift left'],
  SHR: ['≫', 'Shift right'], SSHR: ['≫', 'Arithmetic shift right'], SHIFT: ['⇄', 'Shift'], SHIFTX: ['⇄', 'Select bits'],
};
const registerType = /^(?:[AS]DFF|DFF|ALDFF|DFFE|FF)/;
const latchType = /^(?:A?DLATCH|SR)/;

export function yosysModuleLabel(type: string, definition: YosysModule) {
  return definition.attributes?.hdlname ?? type;
}

function cellSymbol(type: string, parameters?: YosysCell['parameters']): Symbol {
  const name = type.replace(/^\$_?|_$/g, '').toUpperCase();
  if (Object.hasOwn(gates, name)) return gates[name];
  if (Object.hasOwn(operators, name)) {
    const [glyph, caption] = operators[name];
    return { shape: 'operator', glyph, caption };
  }
  if (/^(?:[BP]?MUX|DEMUX)/.test(name)) return { shape: 'mux', caption: name.startsWith('DEMUX') ? 'Demultiplexer' : 'Multiplexer' };
  if (registerType.test(name)) {
    const clockPolarity = parameters?.CLK_POLARITY;
    return { shape: 'register', caption: 'Register', negativeClock: clockPolarity ? /^0+$/.test(clockPolarity) : /^(?:DFF\w*)_N/.test(name) };
  }
  if (latchType.test(name)) return { shape: 'latch', caption: 'Latch' };
  return { shape: 'cell', caption: name.replaceAll('_', ' ') };
}

function bitRange(signal: Signal, indices?: number[]) {
  if (!(indices?.length ?? signal.bits.length) || (signal.bits.length === 1 && !signal.offset)) return '';
  const offset = signal.offset ?? 0;
  const indexAt = (index: number) => offset + (signal.upto ? signal.bits.length - 1 - index : index);
  if (!indices) return signal.bits.length === 1 ? `[${offset}]` : `[${indexAt(signal.bits.length - 1)}:${indexAt(0)}]`;
  const ordered = [...indices].sort((a, b) => b - a);
  if (ordered.length === 1) return `[${indexAt(ordered[0])}]`;
  if (ordered[0] - ordered.at(-1)! === ordered.length - 1) return `[${indexAt(ordered[0])}:${indexAt(ordered.at(-1)!)}]`;
  if (ordered.length > 8) return `[${indexAt(ordered[0])},…,${indexAt(ordered.at(-1)!)}]`;
  return `[${ordered.map(indexAt).join(',')}]`;
}

function pin(name: string, signal: Signal): Pin {
  return { name, width: signal.bits.length, range: bitRange(signal) };
}

export function schematicPinY(data: SchematicNodeData, index: number, count: number, side: 'input' | 'output') {
  const center = data.height / 2;
  if (data.shape === 'inout') return center + (side === 'input' ? 5 : -5);
  const boxed = boxedShapes.has(data.shape);
  const middle = center + (boxed ? 2 : 0);
  const spread = boxed ? data.height - 36 : 18;
  return count < 2 ? middle : middle + spread * (index / (count - 1) - 0.5);
}

function makeNode(id: string, label: string, kind: string, symbol: Symbol, inputs: Pin[], outputs: Pin[], moduleType?: string): SchematicNode {
  const port = ['input', 'output', 'inout'].includes(symbol.shape);
  const box = boxedShapes.has(symbol.shape);
  const width = port ? 118 : symbol.shape === 'constant' ? 55 : box ? 156 : 108;
  const height = port ? 37 : symbol.shape === 'constant' ? 34 : Math.max(60, 24 + Math.max(inputs.length, outputs.length) * 19);
  const ariaLabel = port ? `${kind} ${label}` : moduleType ? `Module instance ${label}, ${symbol.caption}` : `${symbol.caption}, ${kind}`;
  return { id, type: 'device', position: { x: 0, y: 0 }, data: { label, kind, ...symbol, width, height, inputs, outputs, moduleType }, ariaLabel };
}

function signalNames(module: YosysModule) {
  // Give interface names precedence over generated aliases for the same bits.
  const signals = { ...module.netnames, ...module.ports };
  const namesByBit = new Map<LogicBit, string[]>();
  for (const name of new Set([...Object.keys(module.ports), ...Object.keys(module.netnames)])) {
    const signal = signals[name];
    if (signal.hide_name || name.startsWith('$')) continue;
    for (const bit of new Set(signal.bits)) {
      if (typeof bit === 'string') continue;
      const names = namesByBit.get(bit) ?? [];
      names.push(name);
      namesByBit.set(bit, names);
    }
  }
  return (bits: LogicBit[]) => {
    if (bits.length === 1 && typeof bits[0] === 'string') return `Logic ${bits[0].toUpperCase()}`;
    const name = namesByBit.get(bits[0])?.find(alias => bits.every(bit => namesByBit.get(bit)?.includes(alias)));
    if (!name) return undefined;
    const bitSet = new Set(bits);
    const signal = signals[name];
    const indices = signal.bits.flatMap((bit, index) => bitSet.has(bit) ? [index] : []);
    return name + bitRange(signal, indices);
  };
}

function layoutNodes(nodes: SchematicNode[], edges: Connection[]) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const parents = new Map(nodes.map(node => [node.id, new Set<string>()]));
  const children = new Map(nodes.map(node => [node.id, new Set<string>()]));
  for (const { source, target } of edges) {
    if (source === target || byId.get(target)?.data.shape === 'inout') continue;
    parents.get(target)!.add(source);
    children.get(source)!.add(target);
  }
  const remaining = new Set(byId.keys());
  const levels = new Map<string, number>();
  const ready = nodes.filter(node => !parents.get(node.id)!.size).map(node => node.id);
  for (let cursor = 0; remaining.size;) {
    // Clocked cells provide a natural cut for feedback loops. Remaining
    // combinational cycles still retain all wires in the displayed graph.
    if (cursor === ready.length) {
      const cut = [...remaining].find(id => ['register', 'latch'].includes(byId.get(id)!.data.shape));
      ready.push(cut ?? remaining.values().next().value!);
    }
    const id = ready[cursor++];
    const predecessors = parents.get(id)!;
    const level = predecessors.size ? 1 + Math.max(0, ...[...predecessors].map(source => levels.get(source) ?? 0)) : 0;
    levels.set(id, level);
    remaining.delete(id);
    for (const target of children.get(id)!) {
      if (remaining.has(target) && [...parents.get(target)!].every(source => !remaining.has(source))) ready.push(target);
    }
  }

  const entries = nodes.filter(node => node.data.shape !== 'output');
  const last = Math.max(0, ...entries.map(node => levels.get(node.id)!)) + 1;
  const columns = new Map<number, SchematicNode[]>();
  for (const node of nodes) {
    const { id, data } = node;
    let column = levels.get(id)!;
    if (data.shape === 'output') column = last;
    if (data.shape === 'constant' && children.get(id)!.size) {
      column = Math.max(0, Math.min(...[...children.get(id)!].map(child => levels.get(child)!)) - 1);
    }
    const group = columns.get(column) ?? [];
    group.push(node);
    columns.set(column, group);
  }
  const bands = new Map<string, { index: number; left: number; right: number }>();
  const orderedColumns = [...columns].sort(([left], [right]) => left - right);
  let x = 0;
  for (const [index, [, column]] of orderedColumns.entries()) {
    const width = Math.max(...column.map(node => node.data.width));
    const gap = 32;
    let y = -(column.reduce((total, node) => total + node.data.height + gap, 0) - gap) / 2;
    for (const node of column) {
      node.position = { x: x + (width - node.data.width) / 2, y };
      bands.set(node.id, { index, left: x, right: x + width });
      y += node.data.height + gap;
    }
    x += width + 78;
  }
  return bands;
}

function wireChannels(nodes: SchematicNode[], connections: Connection[], bands: ReturnType<typeof layoutNodes>) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const byGap = new Map<number, Map<string, Connection[]>>();
  for (const connection of connections) {
    const source = bands.get(connection.source)!;
    const target = bands.get(connection.target)!;
    const shape = byId.get(connection.target)!.data.shape;
    if (source.index + 1 !== target.index || shape === 'inout' || (shape === 'mux' && connection.targetHandle === 'in:S')) continue;
    const groups = byGap.get(source.index) ?? new Map<string, Connection[]>();
    const key = JSON.stringify([connection.source, connection.sourceHandle, connection.bits]);
    const wires = groups.get(key) ?? [];
    wires.push(connection);
    groups.set(key, wires);
    byGap.set(source.index, groups);
  }

  function placedPinY(id: string, handle: string, side: 'input' | 'output') {
    const { position, data } = byId.get(id)!;
    const pins = side === 'output' ? data.outputs : data.inputs.filter(pin => data.shape !== 'mux' || pin.name !== 'S');
    const name = handle.slice(side === 'output' ? 4 : 3);
    return position.y + schematicPinY(data, pins.findIndex(pin => pin.name === name), pins.length, side);
  }

  const channels = new Map<Connection, WireChannel>();
  for (const groups of byGap.values()) {
    const branches = [...groups.values()];
    const start = bands.get(branches[0][0].source)!.right;
    const end = bands.get(branches[0][0].target)!.left;
    branches.forEach((wires, index) => {
      // A source pin can carry disjoint slices or a reversed bus. Only
      // exact ordered bit matches share a trunk, including repeated bits.
      const x = start + (end - start) * (index + 1) / (branches.length + 1);
      const shared = wires.length > 1;
      const junctions: number[] = [];
      if (shared) {
        const sourceY = placedPinY(wires[0].source, wires[0].sourceHandle, 'output');
        const targets = new Set(wires.map(wire => placedPinY(wire.target, wire.targetHandle, 'input')));
        const low = Math.min(sourceY, ...targets);
        const high = Math.max(sourceY, ...targets);
        // Intermediate branch rows have two vertical legs. At the source
        // row a continuation to the right also creates a tee.
        for (const y of new Set([sourceY, ...targets])) {
          if ((low < y && y < high) || (y === sourceY && targets.has(y) && low < high)) junctions.push(y);
        }
      }
      wires.forEach((wire, branch) => channels.set(wire, { x, shared, junctions: branch === 0 ? junctions : [] }));
    });
  }
  return channels;
}

export function netlistGraph(module: YosysModule, modules: YosysNetlist['modules'] = {}) {
  const nodes: SchematicNode[] = [];
  const endpoints: Endpoint[] = [];
  if (Object.keys(module.ports).length + Object.keys(module.cells).length > 500) throw Error('This module has more than 500 cells or ports. Open a smaller instance.');
  for (const [name, port] of Object.entries(module.ports)) {
    const id = `port:${name}`;
    const terminal = pin(name, port);
    const direction = port.direction === 'input' ? 'output' : port.direction === 'output' ? 'input' : 'inout';
    nodes.push(makeNode(id, name, port.direction, { shape: port.direction, caption: terminal.range }, direction === 'output' ? [] : [terminal], direction === 'input' ? [] : [terminal]));
    endpoints.push({ id, name, direction, bits: port.bits });
  }
  for (const [name, cell] of Object.entries(module.cells)) {
    const id = `cell:${name}`;
    const definition = Object.hasOwn(modules, cell.type) ? modules[cell.type] : undefined;
    const symbol: Symbol = definition ? { shape: 'module', caption: yosysModuleLabel(cell.type, definition) } : cellSymbol(cell.type, cell.parameters);
    const inputs: Pin[] = [];
    const outputs: Pin[] = [];
    for (const [terminal, bits] of Object.entries(cell.connections)) {
      const direction = cell.port_directions[terminal] ?? 'input';
      const item = pin(terminal, { ...definition?.ports[terminal], bits });
      if (direction !== 'output') inputs.push(item);
      if (direction !== 'input') outputs.push(item);
      endpoints.push({ id, name: terminal, direction, bits });
    }
    inputs.sort((a, b) => Number(/^(CLK|C)$/.test(a.name)) - Number(/^(CLK|C)$/.test(b.name)));
    nodes.push(makeNode(id, name, cell.type, symbol, inputs, outputs, definition ? cell.type : undefined));
  }

  const drivers = new Map<LogicBit, Endpoint[]>();
  for (const endpoint of endpoints) {
    if (endpoint.direction === 'input') continue;
    for (const bit of new Set(endpoint.bits)) {
      if (typeof bit === 'string') continue;
      const sources = drivers.get(bit) ?? [];
      sources.push(endpoint);
      drivers.set(bit, sources);
    }
  }
  const grouped = new Map<string, Connection>();
  for (const target of endpoints) {
    if (target.direction === 'output') continue;
    for (const bit of target.bits) {
      if (typeof bit === 'string' && !drivers.has(bit)) {
        const id = `constant:${bit}`;
        nodes.push(makeNode(id, bit.toUpperCase(), 'constant', { shape: 'constant', caption: 'Logic constant' }, [], [pin('Y', { bits: [bit] })]));
        drivers.set(bit, [{ id, name: 'Y', direction: 'output', bits: [bit] }]);
      }
      for (const source of drivers.get(bit) ?? []) {
        if (source === target || (source.direction === 'inout' && target.direction === 'inout' && source.id > target.id)) continue;
        const key = JSON.stringify([source.id, source.name, target.id, target.name]);
        const edge = grouped.get(key) ?? { source: source.id, sourceHandle: `out:${source.name}`, target: target.id, targetHandle: `in:${target.name}`, bits: [] };
        edge.bits.push(bit);
        grouped.set(key, edge);
        if (grouped.size > 4000) throw Error('This module has too many connections for the browser view.');
      }
    }
  }

  const connections = [...grouped.values()];
  const channels = wireChannels(nodes, connections, layoutNodes(nodes, connections));
  const nameOf = signalNames(module);
  const edges = connections.map((connection, index) => {
    const { bits, ...edge } = connection;
    const uniqueBits = [...new Set(bits)];
    return {
      id: `net:${index}`, ...edge, label: bits.length > 1 ? String(bits.length) : undefined,
      data: { bits: uniqueBits, width: bits.length, name: nameOf(uniqueBits), channel: channels.get(connection) },
    };
  });
  return { nodes, edges };
}
