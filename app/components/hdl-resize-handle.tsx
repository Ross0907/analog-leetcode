"use client";
import type { RefObject } from 'react';
import { WorkspaceDivider } from './workspace-divider';
import styles from './hdl-workspace.module.css';

export function HdlResizeHandle({ axis, value, min, max, initial, container, label, controls, onChange, onDragging }: { axis: 'x' | 'y'; value: number; min: number; max: number; initial: number; container: RefObject<HTMLDivElement | null>; label: string; controls: string; onChange: (value: number) => void; onDragging: (dragging: boolean) => void }) {
  return <WorkspaceDivider className={styles.resizeHandle} orientation={axis === 'x' ? 'vertical' : 'horizontal'}
    label={label} controls={controls} value={value} minimum={min} maximum={max} defaultValue={min} resetOnDoubleClick={false}
    liveSnapPoints={[min, initial, max]}
    unitsPerPixel={() => {
      const bounds = container.current?.getBoundingClientRect();
      return 100 / (bounds ? (axis === 'x' ? bounds.width : bounds.height) : 0);
    }}
    onChange={onChange} onActive={onDragging}/>;
}
