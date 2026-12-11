"use client";
import { useEffect, useRef, type PointerEvent, type RefObject } from 'react';
import { circuitJsElementName, observeCircuitJsPaint, supportsCircuitJsCurrent, type CircuitJsApi, type CircuitJsProbe } from '../../lib/circuitjs';
import { isProbeWire, probeAttachment, probeNodeName, probePosition } from '../../lib/circuitjs-probes';
import styles from './circuitjs-workbench.module.css';
type Point = { x: number; y: number };
const gripDirections: Point[] = [{ x: -32, y: -29 }, { x: 32, y: -29 }, { x: -32, y: 29 }, { x: 32, y: 29 }, { x: -54, y: 0 }, { x: 54, y: 0 }, { x: 0, y: -48 }, { x: 0, y: 48 }];
const boundOffset = (value: number) => Math.max(-200, Math.min(200, value));

/** Independent probe controls never dispatch a native component drag. */
export function SchematicProbeOverlay({ api, frame, probes, disabled, onChange, onMessage, selectedProbeIds = [], onSelectProbe }: {
  api: RefObject<CircuitJsApi | null>; frame: RefObject<HTMLIFrameElement | null>; probes: CircuitJsProbe[];
  disabled?: boolean; onChange: (probes: CircuitJsProbe[]) => void; onMessage: (message: string) => void;
  selectedProbeIds?: string[]; onSelectProbe?: (id: string, additive?: boolean) => void;
}) {
  const groupsRef = useRef(new Map<string, SVGGElement>());
  const overlayRef = useRef<SVGSVGElement>(null);
  const viewportRef = useRef<SVGGElement>(null);
  const zoomRef = useRef<{ api: CircuitJsApi | null; initial: number; ratio: number }>({ api: null, initial: 0, ratio: 1 });
  const updateDragRef = useRef<() => void>(() => {});
  const offsetsRef = useRef(new Map<string, Point>());
  const dragRef = useRef<{ id: string; start: Point; offset: Point; current: Point } | null>(null);
  useEffect(() => {
    const iframe = frame.current;
    const nativeDocument = iframe?.contentDocument;
    const canvas = nativeDocument?.querySelector('canvas');
    const overlay = overlayRef.current;
    const viewport = viewportRef.current;
    const native = api.current;
    if (!native || !nativeDocument || !canvas || !viewport || !overlay) return;
    const enabled = probes.filter(probe => probe.enabled);
    const offsets = offsetsRef.current;
    let layoutKey = '';
    let cameraKey = '';
    let obscured = false;
    let previousDrag: { id: string; offset: Point } | null = null;
    function placeGrip(id: string, offset: Point) {
      const group = groupsRef.current.get(id);
      group?.querySelector('[data-lead]')?.setAttribute('d', `M0 0 L${offset.x} ${offset.y}`);
      group?.querySelector('[data-grip]')?.setAttribute('transform', `translate(${offset.x} ${offset.y})`);
      group?.querySelector('[data-body]')?.setAttribute('transform', `rotate(${Math.atan2(offset.y, offset.x) * 180 / Math.PI})`);
    }
    function renderDrag() {
      const drag = dragRef.current;
      if (previousDrag && previousDrag.id !== drag?.id) placeGrip(previousDrag.id, previousDrag.offset);
      previousDrag = null;
      if (drag) {
        const original = offsets.get(drag.id);
        if (original) previousDrag = { id: drag.id, offset: original };
        placeGrip(drag.id, drag.current);
      }
    }
    updateDragRef.current = renderDrag;
    const position = () => {
      const modal = nativeDocument.querySelector('.gwt-DialogBox');
      const modalOpen = Boolean(modal && modal.getClientRects().length);
      if (modalOpen !== obscured) overlay.style.visibility = modalOpen ? 'hidden' : '';
      obscured = modalOpen;
      if (obscured) return;
      const { scale: zoom, x: offsetX, y: offsetY } = native.getViewportTransform();
      if (!(zoom > 0)) return;
      if (zoomRef.current.api !== native || !zoomRef.current.initial) zoomRef.current = { api: native, initial: zoom, ratio: 1 };
      const initialZoom = zoomRef.current.initial;
      zoomRef.current.ratio = zoom / initialZoom;
      if (enabled.length) {
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const camera = `translate(${rect.left + offsetX} ${rect.top + offsetY}) scale(${zoom})`;
        if (camera !== cameraKey) {
          cameraKey = camera;
          viewport.setAttribute('transform', camera);
        }
        const points = enabled.map(probe => [probe, probePosition(probe)] as const);
        const nextLayout = `${rect.width},${rect.height},${native.getCircuitRevision?.()}:${points.map(([, point]) => `${point.x},${point.y}`).join(';')}`;
        if (nextLayout === layoutKey) return;
        layoutKey = nextLayout;
        offsets.clear();
        const obstacles = native.getElements().filter(element => !isProbeWire(element) && element.getPostCount()).flatMap(element => {
          const xs = Array.from({ length: element.getPostCount() }, (_, i) => rect.left + native.screenX(element.getPostX(i)));
          const ys = Array.from({ length: element.getPostCount() }, (_, i) => rect.top + native.screenY(element.getPostY(i)));
          const bounds = { left: Math.min(...xs) - 10, right: Math.max(...xs) + (element.getType() === 'LabeledNodeElm' ? 45 : 10), top: Math.min(...ys) - 15, bottom: Math.max(...ys) + 15 };
          // Source values sit beside the symbol, outside its terminal envelope.
          // Reserve that ink as well, including the two-line PWL period label.
          if (/VoltageElm$|CurrentElm$/.test(element.getType()) && xs.length === 2) {
            const cx = (xs[0] + xs[1]) / 2, cy = (ys[0] + ys[1]) / 2;
            const width = Math.max(70, (element.getEditableValue()?.text.length ?? 8) * 10) * zoom;
            return [bounds, Math.abs(xs[0] - xs[1]) < Math.abs(ys[0] - ys[1])
              ? { left: cx - width - 20 * zoom, right: cx - 10 * zoom, top: cy - 18 * zoom, bottom: cy + 24 * zoom }
              : { left: cx - width / 2, right: cx + width / 2, top: cy - 42 * zoom, bottom: cy - 8 * zoom }];
          }
          return [bounds];
        });
        const occupied: Point[] = [];
        const ratio = zoomRef.current.ratio;
        for (const [probe, point] of points) {
          const group = groupsRef.current.get(probe.id);
          if (!group) continue;
          const x = rect.left + native.screenX(point.x), y = rect.top + native.screenY(point.y);
          const score = (offset: Point) => {
            const cx = x + ratio * offset.x, cy = y + ratio * offset.y;
            return obstacles.reduce((sum, box) => sum + (cx + 19 * ratio > box.left && cx - 19 * ratio < box.right && cy + 20 * ratio > box.top && cy - 14 * ratio < box.bottom ? 10 : 0), 0)
              + occupied.reduce((sum, other) => sum + (Math.abs(cx - other.x) < 42 * ratio && Math.abs(cy - other.y) < 38 * ratio ? 100 : 0), 0)
              + (cx < rect.left + 24 * ratio || cx > rect.right - 24 * ratio || cy < rect.top + 24 * ratio || cy > rect.bottom - 24 * ratio ? 1000 : 0);
          };
          const offset = probe.markerOffset ?? gripDirections.reduce((best, candidate) => score(candidate) < score(best) ? candidate : best);
          offsets.set(probe.id, offset);
          occupied.push({ x: x + ratio * offset.x, y: y + ratio * offset.y });
          group.setAttribute('transform', `translate(${point.x} ${point.y}) scale(${1 / initialZoom})`);
          placeGrip(probe.id, offset);
        }
        renderDrag();
      }
    };
    // Upstream calls onupdate at the end of its canvas draw, including while paused.
    const unobserve = observeCircuitJsPaint(native, position);
    // A paused circuit does not repaint when a native dialog closes, so also
    // re-check when dialogs are added or removed.
    const dialogs = new MutationObserver(() => { if (obscured !== Boolean(nativeDocument.querySelector('.gwt-DialogBox')?.getClientRects().length)) position(); });
    if (nativeDocument.body) dialogs.observe(nativeDocument.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
    position();
    return () => {
      unobserve();
      dialogs.disconnect();
      updateDragRef.current = () => {};
      overlay.style.visibility = '';
    };
  }, [api, frame, probes]);
  useEffect(()=>{const cancel=(event:KeyboardEvent)=>{if(event.key==='Escape'){dragRef.current=null;updateDragRef.current();}};document.addEventListener('keydown',cancel,true);return()=>document.removeEventListener('keydown',cancel,true);},[]);
  const release = (event: PointerEvent<SVGGElement>, probe: CircuitJsProbe, cancelled = false) => {
    const drag = dragRef.current; dragRef.current = null;
    updateDragRef.current();
    if (!drag || drag.id !== probe.id) return;
    event.stopPropagation();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (cancelled || Math.hypot(event.clientX - drag.start.x, event.clientY - drag.start.y) < 3) return;
    const native = api.current, iframe = frame.current, canvas = iframe?.contentDocument?.querySelector('canvas');
    const rect = canvas?.getBoundingClientRect(), frameRect = iframe?.getBoundingClientRect();
    const hit = native && rect && frameRect ? native.hitTest?.(event.clientX - frameRect.left - rect.left, event.clientY - frameRect.top - rect.top) : null;
    if (native && hit && hit.distance <= 14 && probe.kind === 'voltage') {
      const duplicate = probes.some(other => other.id !== probe.id && other.kind === 'voltage' && other.element.getNodeId(other.post) === hit.element.getNodeId(hit.post));
      if (duplicate) { onMessage('That node already has a probe. Move the grip into clear space to reposition it.'); return; }
      onChange(probes.map(other => other.id === probe.id ? { ...other, ...probeAttachment(hit.element, hit.post, hit.x, hit.y, hit.pathFraction), name: `V(${probeNodeName(native, hit.element, hit.post)})`, markerOffset: undefined } : other));
      onMessage('Probe connected to the selected node.');
    } else {
      if (native && hit && hit.distance <= 14 && probe.kind === 'current' && supportsCircuitJsCurrent(hit.element)) {
        if (probes.some(other => other.id !== probe.id && other.kind === 'current' && other.element === hit.element)) { onMessage('That branch already has a current probe. Move the grip into clear space to reposition it.'); return; }
        const name = `I(${circuitJsElementName(hit.element, native.getElements().indexOf(hit.element))})`;
        onChange(probes.map(other => other.id === probe.id ? { ...other, ...probeAttachment(hit.element, hit.post, hit.x, hit.y, hit.pathFraction), name, markerOffset: undefined } : other));
        onMessage('Current probe connected to the selected branch.');
        return;
      }
      onChange(probes.map(other => other.id === probe.id ? { ...other, markerOffset: drag.current } : other));
      onMessage('Probe moved. Its electrical connection is unchanged.');
    }
  };
  return <svg ref={overlayRef} className={styles.markers} aria-label="Schematic probes"><g ref={viewportRef}>{probes.map((probe, index) => probe.enabled && <g key={probe.id} data-selected={selectedProbeIds.includes(probe.id) || undefined} ref={element => { if (element) groupsRef.current.set(probe.id, element); else groupsRef.current.delete(probe.id); }} style={{ color: `color-mix(in srgb, ${probe.color}, black var(--probe-shade))` }}>
    {selectedProbeIds.includes(probe.id) && <circle r="6" fill="none" stroke="currentColor" strokeWidth="1.5"/>}
    <path data-lead fill="none" stroke="currentColor" strokeWidth="1.6"/><circle r="2.2" fill="currentColor"/>
    <g data-grip role="button" tabIndex={disabled ? -1 : 0} aria-label={`Move probe ${index + 1} ${probe.name}`} aria-pressed={selectedProbeIds.includes(probe.id)} aria-disabled={disabled || undefined} className={styles.probeGrip}
      onPointerDown={event => { if (disabled || event.button !== 0) return; event.preventDefault(); event.stopPropagation(); onSelectProbe?.(probe.id,event.ctrlKey||event.metaKey); event.currentTarget.setPointerCapture(event.pointerId); const offset = offsetsRef.current.get(probe.id) ?? { x: -32, y: -29 }; dragRef.current = { id: probe.id, start: { x: event.clientX, y: event.clientY }, offset, current: offset }; }}
      onPointerMove={event => { const drag = dragRef.current; if (drag?.id === probe.id) { event.preventDefault(); event.stopPropagation(); const ratio = zoomRef.current.ratio; drag.current = { x: boundOffset(drag.offset.x + (event.clientX - drag.start.x) / ratio), y: boundOffset(drag.offset.y + (event.clientY - drag.start.y) / ratio) }; updateDragRef.current(); } }}
      onPointerUp={event => release(event, probe)} onPointerCancel={event => release(event, probe, true)}
      onKeyDown={event => { if (disabled) return; if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelectProbe?.(probe.id,event.ctrlKey||event.metaKey); return; } const step = (event.shiftKey ? 20 : 5) / zoomRef.current.ratio, offset = offsetsRef.current.get(probe.id) ?? { x: -32, y: -29 }; if (event.key.toLowerCase() === 'r') { event.preventDefault(); const direction = event.shiftKey ? -1 : 1; onChange(probes.map(other => other.id === probe.id ? { ...other, markerOffset: { x: -offset.y * direction, y: offset.x * direction } } : other)); return; } const delta = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, number[]>)[event.key]; if (delta) { event.preventDefault(); onSelectProbe?.(probe.id,event.ctrlKey||event.metaKey); onChange(probes.map(other => other.id === probe.id ? { ...other, markerOffset: { x: boundOffset(offset.x + delta[0]), y: boundOffset(offset.y + delta[1]) } } : other)); } }}>
      <title>{probe.name} · Drag into clear space, or drop on a wire to reconnect. Arrow keys move the grip; R rotates it.</title>
      <circle r="18" fill="transparent"/>
      <path data-body d="M-12 0 L-6 -4 H9 Q12 -4 12 -1 V1 Q12 4 9 4 H-6 Z M9 -4 V4" fill="var(--probe-paper)" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"/>
      <text x="0" y="19" fill="currentColor" textAnchor="middle" fontSize="10" fontWeight="600" fontFamily="system-ui,sans-serif">{probe.kind === 'current' ? 'I' : ''}{index + 1}</text>
    </g>
  </g>)}</g></svg>;
}
