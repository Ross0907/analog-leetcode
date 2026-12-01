"use client";

/* eslint-disable jsx-a11y-x/no-noninteractive-element-interactions, jsx-a11y-x/no-noninteractive-tabindex -- Keyboard-operable ARIA splitter with an adjustable value. */
import { useRef, type PointerEvent } from 'react';

export function WorkspaceDivider({ label, orientation, value, minimum, maximum, defaultValue, step = 2, unitsPerPixel = () => 1, onChange, onActive, className, controls, hidden, resetOnDoubleClick = true }: {
  label: string; orientation: 'horizontal' | 'vertical'; value: number; minimum: number; maximum: number; defaultValue: number; step?: number;
  unitsPerPixel?: () => number; onChange: (value: number) => void; onActive?: (active: boolean) => void; className?: string;
  controls?: string; hidden?: boolean; resetOnDoubleClick?: boolean;
}) {
  const dragRef = useRef<{ id: number; coordinate: number; value: number; scale: number } | null>(null);
  const clamp = (next: number) => Math.min(maximum, Math.max(minimum, next));
  const coordinate = (event: PointerEvent<HTMLDivElement>) => orientation === 'vertical' ? event.clientX : event.clientY;
  function finish(target: HTMLDivElement, pointerId: number, finalCoordinate?: number) {
    const start = dragRef.current;
    if (start?.id !== pointerId) return;
    dragRef.current = null;
    delete target.dataset.dragging;
    target.style.removeProperty('--divider-offset');
    if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
    if (finalCoordinate !== undefined) {
      const next = clamp(start.value + (finalCoordinate - start.coordinate) * start.scale);
      if (next !== start.value) onChange(next);
    }
    onActive?.(false);
  }

  return <div role="separator" tabIndex={0} className={className} aria-label={label} aria-controls={controls} aria-orientation={orientation} hidden={hidden} data-workspace-divider
    aria-valuemin={minimum} aria-valuemax={maximum} aria-valuenow={Math.round(value)}
    onDoubleClick={resetOnDoubleClick ? () => onChange(defaultValue) : undefined}
    onPointerDown={(event) => {
      if (event.button !== 0 || dragRef.current) return;
      const scale = unitsPerPixel();
      if (!Number.isFinite(scale) || scale <= 0) return;
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
      dragRef.current = { id: event.pointerId, coordinate: coordinate(event), value, scale };
      event.currentTarget.dataset.dragging = '';
      onActive?.(true);
    }}
    onPointerMove={(event) => {
      const start = dragRef.current;
      if (start?.id !== event.pointerId) return;
      // Move a composited divider guide while the simulator canvas keeps its size.
      const next = clamp(start.value + (coordinate(event) - start.coordinate) * start.scale);
      event.currentTarget.style.setProperty('--divider-offset', `${(next - start.value) / start.scale}px`);
    }}
    onPointerUp={(event) => finish(event.currentTarget, event.pointerId, coordinate(event))}
    onPointerCancel={(event) => finish(event.currentTarget, event.pointerId)}
    onLostPointerCapture={(event) => finish(event.currentTarget, event.pointerId)}
    onKeyDown={(event) => {
      if (event.key === 'Escape' && dragRef.current) {
        finish(event.currentTarget, dragRef.current.id);
        return;
      }
      const negative = orientation === 'vertical' ? 'ArrowLeft' : 'ArrowUp';
      const positive = orientation === 'vertical' ? 'ArrowRight' : 'ArrowDown';
      if (![negative, positive, 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      onChange(clamp(event.key === 'Home' ? defaultValue : event.key === 'End' ? maximum : value + (event.key === negative ? -step : step)));
    }}><span aria-hidden="true"/></div>;
}
