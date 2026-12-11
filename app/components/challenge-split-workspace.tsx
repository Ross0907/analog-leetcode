"use client";

import { createContext, use, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { FileText, FlaskConical, Maximize2, Minimize2, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { WorkspaceDivider } from "./workspace-divider";

const STORAGE_KEY = "anacode-challenge-split";
const MIN_PERCENT = 16;
const MAX_PERCENT = 58;
const DEFAULT_PERCENT = 25;
type ProblemMode = "expanded" | "compact" | "collapsed";
type ProblemTab = "description" | "solutions";
const subscribeHydration = () => () => {};
const ChallengeActionsContext = createContext<HTMLDivElement | null | undefined>(undefined);

export function useChallengeActionsTarget() {
  return use(ChallengeActionsContext);
}

export function ChallengeSplitWorkspace({ navigation, utilities, description, solutions, workbench }: {
  navigation: ReactNode;
  utilities: ReactNode;
  description: ReactNode;
  solutions?: ReactNode;
  workbench: ReactNode;
}) {
  const hydrated = useSyncExternalStore(subscribeHydration, () => true, () => false);
  const [actionsTarget, setActionsTarget] = useState<HTMLDivElement | null>(null);
  const [problemPercent, setProblemPercent] = useState(DEFAULT_PERCENT);
  const [problemMode, setProblemMode] = useState<ProblemMode>("expanded");
  const [resizing, setResizing] = useState(false);
  const [problemTab, setProblemTab] = useState<ProblemTab>("description");
  const containerRef = useRef<HTMLDivElement>(null);
  const hideRef = useRef<HTMLButtonElement>(null);
  const showRef = useRef<HTMLButtonElement>(null);
  const moveFocusRef = useRef(false);
  const descriptionHidden = problemMode === "collapsed";
  const compact = problemMode === "compact";
  const resizeLabel = compact ? "Expand description" : "Compact description";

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

  useEffect(() => {
    if (!moveFocusRef.current) return;
    moveFocusRef.current = false;
    (descriptionHidden ? showRef : hideRef).current?.focus();
  }, [descriptionHidden]);

  function setPaneWidth(width: number) {
    setProblemPercent(width);
    persist(STORAGE_KEY, width.toFixed(2));
  }

  function changeDescription(next: ProblemMode) {
    moveFocusRef.current = descriptionHidden || next === "collapsed";
    setProblemMode(next);
    if (next === "compact") setPaneWidth(Math.min(problemPercent, 21));
    persist(`${STORAGE_KEY}-mode`, next);
  }

  return (
    <>
    <header className="challenge-appbar" aria-label="Challenge controls">
      <div className="challenge-appbar-inner">
        <div className="challenge-appbar-navigation">
          {navigation}
          {descriptionHidden && <button ref={showRef} className="challenge-icon-button challenge-description-reopen" type="button" disabled={!hydrated}
            aria-controls="problem-description-pane" aria-expanded={false} aria-label="Show description" title="Show description"
            onClick={() => changeDescription("expanded")}><PanelLeftOpen size={16} aria-hidden="true" /></button>}
        </div>
        <div className="challenge-appbar-primary" ref={setActionsTarget} />
        <div className="challenge-appbar-actions">{utilities}</div>
      </div>
    </header>
    <div
      ref={containerRef}
      className="challenge-workspace"
      data-problem-mode={problemMode}
      data-resizing={resizing || undefined}
      style={{ "--problem-pane-percent": `${problemPercent}%` } as CSSProperties}
    >
      <section id="problem-description-pane" className="brief-pane" aria-labelledby="problem-description-title" hidden={descriptionHidden}>
        <div className="problem-pane-header">
          <div className="problem-pane-tabs" role="tablist" aria-label="Problem panels">
            <button id="problem-description-title" type="button" role="tab" aria-selected={problemTab === "description"} aria-controls="problem-tab-description"
              onClick={() => setProblemTab("description")}><FileText size={15} aria-hidden="true" /> Description</button>
            {solutions && <button id="problem-solutions-tab" type="button" role="tab" aria-selected={problemTab === "solutions"} aria-controls="problem-tab-solutions"
              onClick={() => setProblemTab("solutions")}><FlaskConical size={15} aria-hidden="true" /> Solutions</button>}
          </div>
          <div className="problem-pane-controls" role="group" aria-label="Description controls">
            <button className="challenge-icon-button" type="button" disabled={!hydrated} aria-label={resizeLabel} title={resizeLabel}
              aria-controls="problem-description-pane" onClick={() => changeDescription(compact ? "expanded" : "compact")}>
              {compact ? <Maximize2 size={15} aria-hidden="true" /> : <Minimize2 size={15} aria-hidden="true" />}
            </button>
            <button ref={hideRef} className="challenge-icon-button" type="button" disabled={!hydrated} aria-label="Hide description" title="Hide description"
              aria-controls="problem-description-pane" aria-expanded={true} onClick={() => changeDescription("collapsed")}>
              <PanelLeftClose size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div id="problem-tab-description" className="problem-tab-panel" role="tabpanel" aria-labelledby="problem-description-title" hidden={problemTab !== "description"}
          onClickCapture={(event) => {
            const link = (event.target as HTMLElement).closest('a[href="#solution-rankings"]');
            if (!link || !solutions) return;
            event.preventDefault();
            setProblemTab("solutions");
          }}>{description}</div>
        {solutions && <div id="problem-tab-solutions" className="problem-tab-panel" role="tabpanel" aria-labelledby="problem-solutions-tab" hidden={problemTab !== "solutions"}>{solutions}</div>}
      </section>
      <WorkspaceDivider
        className="challenge-splitter"
        hidden={descriptionHidden}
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
      <ChallengeActionsContext value={actionsTarget}>{workbench}</ChallengeActionsContext>
    </div>
    </>
  );
}

function persist(key: string, value: string) {
  try { window.localStorage.setItem(key, value); } catch { /* Resizing still works without storage. */ }
}
