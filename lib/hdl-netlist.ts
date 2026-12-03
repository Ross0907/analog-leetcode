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
type PinSide = 'left' | 'right' | 'top' | 'bottom';
type Pin = { name: string; label: string; width: number; range: string; side: PinSide; inverted: boolean };
type Body = { x: number; y: number; width: number; height: number };
export type SchematicNodeData = Symbol & {
  label: string;
  kind: string;
  primitive: string;
  instance?: string;
  body: Body;
  stack: number;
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
const portShapes = new Set<SchematicShape>(['input', 'output', 'inout']);
const pinPitch = 20;
const lead = 10;
const captionHeight = 16;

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

function cellSymbol(name: string, parameters?: YosysCell['parameters']): Symbol {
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

function primitiveName(type: string, symbol: Symbol, cell: YosysCell) {
  if (symbol.shape === 'register') {
    if ('ARST' in cell.connections || 'ALOAD' in cell.connections || /^(?:A?LDFF|ADFF)/.test(type)) return 'RTL_REG_ASYNC';
    if ('SRST' in cell.connections || /^SDFF/.test(type)) return 'RTL_REG_SYNC';
    return 'RTL_REG';
  }
  if (symbol.shape === 'latch') return 'RTL_LATCH';
  if (type === 'NOT') return 'RTL_INV';
  return symbol.shape === 'cell' ? cell.type : `RTL_${type}`;
}

function cellPin(name: string, signal: Signal, symbol: Symbol, cell: YosysCell, output: boolean) {
  const side = output ? 'right' : 'left';
  if (symbol.shape === 'module' || symbol.shape === 'cell') return pin(name, signal, side);

  if (symbol.shape === 'register' || symbol.shape === 'latch') {
    if (name === 'CLK' || name === 'C') return pin(name, signal, 'left', 'C', !!symbol.negativeClock);
    if (name === 'ARST' || name === 'SRST' || name === 'R') {
      const lowered = cell.type.match(/_([PN])([PN])([01])(?:[PN])?_$/);
      const value = cell.parameters?.[`${name}_VALUE`] ?? lowered?.[3];
      const label = value && /^0+$/.test(value) ? 'CLR' : value && /^1+$/.test(value) ? 'PRE' : name;
      const inverted = /^0+$/.test(cell.parameters?.[`${name}_POLARITY`] ?? '') || lowered?.[2] === 'N';
      return pin(name, signal, 'top', label, inverted);
    }
    if (name === 'ALOAD') return pin(name, signal, 'top', 'LOAD', /^0+$/.test(cell.parameters?.ALOAD_POLARITY ?? ''));
    if (name === 'EN' || name === 'E') return pin(name, signal, 'left', 'CE', /^0+$/.test(cell.parameters?.EN_POLARITY ?? ''));
    return pin(name, signal, side);
  }

  if (symbol.shape === 'mux') {
    if (name === 'S') return pin(name, signal, 'bottom');
    if (cell.type === '$mux' || cell.type === '$_MUX_') {
      if (name === 'A') return pin(name, signal, 'left', 'I1');
      if (name === 'B') return pin(name, signal, 'left', 'I0');
    }
  }
  if (symbol.shape === 'buffer' && name === 'EN') return pin(name, signal, 'bottom');
  const label = name === 'Y' && output ? 'O' : name === 'A' && !output ? 'I0' : name === 'B' && !output ? 'I1' : name;
  return pin(name, signal, side, label);
}

function orderInputPins(inputs: Pin[], symbol: Symbol, cell: YosysCell) {
  if (symbol.shape === 'register') {
    inputs.sort((a, b) => Number(b.label === 'C') - Number(a.label === 'C'));
  } else if (symbol.shape === 'mux' && (cell.type === '$mux' || cell.type === '$_MUX_')) {
    inputs.sort((a, b) => a.label.localeCompare(b.label));
  } else if (cell.type === '$add') {
    const isConstant = (terminal: Pin) => cell.connections[terminal.name].every(bit => typeof bit === 'string');
    inputs.sort((a, b) => Number(isConstant(b)) - Number(isConstant(a)));
  }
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

function pin(name: string, signal: Signal, side: PinSide, label = name, inverted = false): Pin {
  return { name, label, width: signal.bits.length, range: bitRange(signal), side, inverted };
}

export function schematicPinY(data: SchematicNodeData, index: number, count: number, side: 'input' | 'output') {
  const { body, shape } = data;
  const center = body.y + body.height / 2;
  if (shape === 'inout') return center + (side === 'input' ? 4 : -4);
  if (shape === 'module') return body.y + 32 + index * pinPitch;
  return count < 2 ? center : center + (index - (count - 1) / 2) * pinPitch;
}

export function schematicPinX(data: SchematicNodeData, index: number, count: number) {
  const { body } = data;
  if (data.shape === 'mux' || data.shape === 'buffer') {
    const center = body.x + body.width / 2;
    return count < 2 ? center : center + (index - (count - 1) / 2) * pinPitch;
  }
  return body.x + 20 + index * pinPitch;
}

function symbolBounds(shape: SchematicShape, label: string, inputs: Pin[], outputs: Pin[]) {
  if (portShapes.has(shape)) {
    const terminal = inputs[0] ?? outputs[0];
    const labelWidth = Math.min(180, Math.max(12, Math.ceil((label.length + terminal.range.length) * 6.6)));
    const width = labelWidth + 25;
    return { width, height: 14, body: { x: shape === 'output' ? 0 : labelWidth + 4, y: 0, width: 21, height: 14 }, stack: 0 };
  }
  if (shape === 'constant') return { width: 40, height: 24, body: { x: 6, y: 4, width: 28, height: 16 }, stack: 0 };

  const boxed = boxedShapes.has(shape);
  const horizontalPins = Math.max(inputs.filter(terminal => terminal.side === 'left').length, outputs.filter(terminal => terminal.side === 'right').length);
  const verticalPins = Math.max(inputs.filter(terminal => terminal.side === 'top').length, inputs.filter(terminal => terminal.side === 'bottom').length);
  const stack = shape === 'register' && outputs.some(terminal => terminal.width > 1) ? 12 : 0;
  const width = boxed ? Math.max(60, (verticalPins + 1) * pinPitch) : 40;
  const defaultHeight = boxed || shape === 'mux' ? 60 : shape === 'operator' ? 40 : shape === 'not' || shape === 'buffer' ? 24 : 30;
  const height = shape === 'module'
    ? Math.max(62, 42 + (horizontalPins - 1) * pinPitch)
    : Math.max(defaultHeight, 10 + (horizontalPins - 1) * pinPitch);
  const body = { x: lead, y: captionHeight, width, height };
  return { width: width + 2 * lead + stack, height: height + 2 * captionHeight + stack, body, stack };
}

function makeNode(id: string, label: string, kind: string, symbol: Symbol, inputs: Pin[], outputs: Pin[], primitive = '', instance?: string, moduleType?: string): SchematicNode {
  const bounds = symbolBounds(symbol.shape, label, inputs, outputs);
  const ariaLabel = portShapes.has(symbol.shape) ? `${kind} ${label}` : moduleType ? `Module instance ${label}, ${symbol.caption}` : `${symbol.caption}, ${kind}`;
  return { id, type: 'device', position: { x: 0, y: 0 }, data: { label, kind, primitive, instance, ...symbol, ...bounds, inputs, outputs, moduleType }, ariaLabel };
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
  function nameOf(bits: LogicBit[]) {
    if (bits.length === 1 && typeof bits[0] === 'string') return `Logic ${bits[0].toUpperCase()}`;
    const name = namesByBit.get(bits[0])?.find(alias => bits.every(bit => namesByBit.get(bit)?.includes(alias)));
    if (!name) return undefined;
    const bitSet = new Set(bits);
    const signal = signals[name];
    const indices = signal.bits.flatMap((bit, index) => bitSet.has(bit) ? [index] : []);
    return name + bitRange(signal, indices);
  }
  function instanceOf(bits: LogicBit[], shape: SchematicShape) {
    const name = namesByBit.get(bits[0])?.find(alias => {
      const signal = signals[alias];
      return signal.bits.length === bits.length && signal.bits.every((bit, index) => bit === bits[index]);
    });
    if (!name) return undefined;
    return shape === 'register' || shape === 'latch' ? `${name}_reg${bitRange(signals[name])}` : `${name}_i`;
  }
  return { nameOf, instanceOf };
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
  // Keep the data-input path through a register in forward order and remove
  // only its returning arcs from the placement constraints.
  const feedback: [string, string][] = [];
  for (const { id, data } of nodes) {
    if (data.shape !== 'register' && data.shape !== 'latch') continue;
    const upstream = new Set<string>();
    const visit = [...parents.get(id)!];
    while (visit.length) {
      const next = visit.pop()!;
      if (upstream.has(next)) continue;
      upstream.add(next);
      for (const source of parents.get(next)!) visit.push(source);
    }
    for (const target of children.get(id)!) {
      if (upstream.has(target)) feedback.push([id, target]);
    }
  }
  for (const [source, target] of feedback) {
    parents.get(target)!.delete(source);
    children.get(source)!.delete(target);
  }
  const remaining = new Set(byId.keys());
  const levels = new Map<string, number>();
  const ready = nodes.filter(node => !parents.get(node.id)!.size).map(node => node.id);
  for (let cursor = 0; remaining.size;) {
    // A remaining combinational cycle still retains all display wires.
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
    const gap = column.every(node => portShapes.has(node.data.shape)) ? 16 : 28;
    let y = -(column.reduce((total, node) => total + node.data.height + gap, 0) - gap) / 2;
    for (const node of column) {
      const inset = width - node.data.width;
      const shape = node.data.shape;
      const offset = shape === 'input' || shape === 'inout' ? inset : shape === 'output' ? 0 : inset / 2;
      node.position = { x: x + offset, y };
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
    const terminal = byId.get(connection.target)!.data.inputs.find(pin => `in:${pin.name}` === connection.targetHandle);
    if (source.index + 1 !== target.index || terminal?.side !== 'left') continue;
    const groups = byGap.get(source.index) ?? new Map<string, Connection[]>();
    const key = JSON.stringify([connection.source, connection.sourceHandle, connection.bits]);
    const wires = groups.get(key) ?? [];
    wires.push(connection);
    groups.set(key, wires);
    byGap.set(source.index, groups);
  }

  function placedPinY(id: string, handle: string, side: 'input' | 'output') {
    const { position, data } = byId.get(id)!;
    const pins = side === 'output' ? data.outputs : data.inputs.filter(pin => pin.side === 'left');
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
  const { nameOf, instanceOf } = signalNames(module);
  for (const [name, port] of Object.entries(module.ports)) {
    const id = `port:${name}`;
    const terminal = pin(name, port, port.direction === 'output' ? 'left' : 'right');
    const direction = port.direction === 'input' ? 'output' : port.direction === 'output' ? 'input' : 'inout';
    nodes.push(makeNode(id, name, port.direction, { shape: port.direction, caption: terminal.range }, direction === 'output' ? [] : [terminal], direction === 'input' ? [] : [terminal]));
    endpoints.push({ id, name, direction, bits: port.bits });
  }
  for (const [name, cell] of Object.entries(module.cells)) {
    const id = `cell:${name}`;
    const definition = Object.hasOwn(modules, cell.type) ? modules[cell.type] : undefined;
    const type = cell.type.replace(/^\$_?|_$/g, '').toUpperCase();
    const symbol: Symbol = definition ? { shape: 'module', caption: yosysModuleLabel(cell.type, definition) } : cellSymbol(type, cell.parameters);
    const inputs: Pin[] = [];
    const outputs: Pin[] = [];
    for (const [terminal, bits] of Object.entries(cell.connections)) {
      const direction = cell.port_directions[terminal] ?? 'input';
      const signal = { ...definition?.ports[terminal], bits };
      if (direction !== 'output') inputs.push(cellPin(terminal, signal, symbol, cell, false));
      if (direction !== 'input') outputs.push(cellPin(terminal, signal, symbol, cell, true));
      endpoints.push({ id, name: terminal, direction, bits });
    }
    orderInputPins(inputs, symbol, cell);
    const primitive = definition ? symbol.caption : primitiveName(type, symbol, cell);
    const instance = definition ? name : outputs.length === 1 ? instanceOf(cell.connections[outputs[0].name], symbol.shape) : undefined;
    nodes.push(makeNode(id, name, cell.type, symbol, inputs, outputs, primitive, instance, definition ? cell.type : undefined));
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
        nodes.push(makeNode(id, bit.toUpperCase(), 'constant', { shape: 'constant', caption: 'Logic constant' }, [], [pin('Y', { bits: [bit] }, 'right')]));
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
