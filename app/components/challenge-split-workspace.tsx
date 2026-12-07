"use client";

import { Children, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { WorkspaceDivider } from "./workspace-divider";

const STORAGE_KEY = "anacode-challenge-split";
const MIN_PERCENT = 16;
const MAX_PERCENT = 58;
const DEFAULT_PERCENT = 25;
type ProblemMode = "expanded" | "compact" | "collapsed";
const subscribeHydration = () => () => {};
const descriptionModes = [
  { mode: "expanded", label: "Expand", action: "Expand description" },
  { mode: "compact", label: "Compact", action: "Compact description" },
  { mode: "collapsed", label: "Hide", action: "Hide description" },
] as const;

export function ChallengeSplitWorkspace({ children }: { children: ReactNode }) {
  const hydrated = useSyncExternalStore(subscribeHydration, () => true, () => false);
  // The layout intentionally normalizes its fixed problem/workspace child slots.
  // eslint-disable-next-line @eslint-react/no-children-to-array
  const panes = Children.toArray(children);
  const [problemPercent, setProblemPercent] = useState(DEFAULT_PERCENT);
  const [problemMode, setProblemMode] = useState<ProblemMode>("expanded");
  const [resizing, setResizing] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let saved = DEFAULT_PERCENT;
    let mode: ProblemMode = "expanded";
    try {
      const width = Number(window.localStorage.getItem(STORAGE_KEY));
      if (Number.isFinite(width) && width >= MIN_PERCENT && width <= MAX_PERCENT) saved = width;
      const preference = window.localStorage.getItem(`${STORAGE_KEY}-mode`);
      if (preference === "compact" || preference === "collapsed") mode = preference;
    } catch { /* Private browser sessions can disable storage. */ }
    const timer = window.setTimeout(() => {
      setProblemPercent(saved);
      setProblemMode(mode);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  function setPaneWidth(width: number) {
    setProblemPercent(width);
    persist(STORAGE_KEY, width.toFixed(2));
  }

  return (
    <>
    <div className="problem-pane-controls" role="group" aria-label="Problem description size">
      <span>Description</span>
      {descriptionModes.map(({ mode, label, action }) => (
        <button key={mode} type="button" disabled={!hydrated} aria-pressed={problemMode === mode}
          aria-controls="problem-description-pane" aria-label={action} title={action} onClick={() => {
            setProblemMode(mode);
            if (mode === 'compact' && problemMode !== 'compact') {
              setPaneWidth(Math.min(problemPercent, 21));
            }
            persist(`${STORAGE_KEY}-mode`, mode);
          }}>{label}</button>
      ))}
    </div>
    <div
      ref={containerRef}
      className="challenge-workspace"
      data-problem-mode={problemMode}
      data-resizing={resizing || undefined}
      style={{ "--problem-pane-percent": `${problemPercent}%` } as CSSProperties}
    >
      <div id="problem-description-pane" className="problem-pane-container" hidden={problemMode === "collapsed"}>{panes[0]}</div>
      <WorkspaceDivider
        className="challenge-splitter"
        hidden={problemMode === "collapsed"}
        label="Resize problem and schematic panes"
        controls="problem-description-pane"
        orientation="vertical"
        minimum={MIN_PERCENT}
        maximum={MAX_PERCENT}
        defaultValue={DEFAULT_PERCENT}
        value={problemPercent}
        unitsPerPixel={() => 100 / (containerRef.current?.clientWidth || 0)}
        onChange={setPaneWidth}
        onActive={setResizing}
      />
      {panes[1]}
    </div>
    </>
  );
}

function persist(key: string, value: string) {
  try { window.localStorage.setItem(key, value); } catch { /* Resizing still works without storage. */ }
}
