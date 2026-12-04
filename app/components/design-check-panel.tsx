'use client';
import type { DesignCheckResult } from '../../lib/design-checks';
import styles from './circuitjs-workbench.module.css';

export type DesignCheckSaveStatus = 'saving' | 'saved' | 'guest' | 'failed' | 'resubmit';
export type CompletedDesignCheck = (
  | { kind: 'result'; results: readonly DesignCheckResult[] }
  | { kind: 'error'; message: string }
) & { saveStatus?: DesignCheckSaveStatus };

const saveMessages: Record<DesignCheckSaveStatus, string> = {
  saving: 'Saving attempt…',
  saved: 'Attempt saved to your profile.',
  guest: 'Guest result. Sign in to save your attempts.',
  failed: 'Could not save this attempt.',
  resubmit: 'This circuit could not be saved. Check or simplify it and submit again.',
};

export default function DesignCheckPanel({ feedback, onRetrySave }: {
  feedback: CompletedDesignCheck | { kind: 'running' } | null;
  onRetrySave: () => void;
}) {
  const results = feedback?.kind === 'result' ? feedback.results : [];
  const passed = results.filter(result => result.passed).length;
  const incomplete = feedback?.kind === 'error' || results.some(result => result.measured === null);
  const verdict = feedback?.kind === 'running' ? 'Testing circuit…'
    : incomplete ? 'Check incomplete'
    : passed === results.length ? 'Simulation tests passed' : 'Needs work';
  const saveStatus = feedback?.kind !== 'running' ? feedback?.saveStatus : undefined;

  return <section aria-label="Circuit design checks" aria-live="polite" aria-atomic="true" className={styles.designCheckFeedback}>
    {feedback && <div className={styles.designCheckCard}>
      <h3>{verdict}</h3>
      {feedback.kind === 'error' && <p>{feedback.message}</p>}
      {feedback.kind === 'result' && <>
        <p>{passed} of {results.length} simulation tests passed.</p>
        <ul>
          {results.map(result => <li key={result.id}>
            <strong className={result.passed ? styles.testPassed : result.measured !== null ? styles.testFailed : undefined}>
              {result.measured === null ? 'Incomplete' : result.passed ? 'Pass' : 'Fail'}
            </strong>
            <span>{result.label}</span>
            <small>{result.message}</small>
          </li>)}
        </ul>
      </>}
      {saveStatus && <p>{saveMessages[saveStatus]}</p>}
      {saveStatus === 'failed' && <button type="button" onClick={onRetrySave}>Retry save</button>}
    </div>}
  </section>;
}
