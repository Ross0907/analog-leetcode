'use client';
import type { DesignCheckResult } from '../../lib/design-checks';
import styles from './circuitjs-workbench.module.css';

export type DesignCheckFeedback =
  | { kind: 'running' }
  | { kind: 'result'; results: readonly DesignCheckResult[] }
  | { kind: 'error'; message: string };

export default function DesignCheckPanel({ feedback }: { feedback: DesignCheckFeedback | null }) {
  const results = feedback?.kind === 'result' ? feedback.results : [];
  const passed = results.filter(result => result.passed).length;
  const incomplete = feedback?.kind === 'error' || results.some(result => result.measured === null);
  const verdict = feedback?.kind === 'running' ? 'Testing circuit…'
    : incomplete ? 'Check incomplete'
    : passed === results.length ? 'Simulation tests passed' : 'Needs work';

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
    </div>}
  </section>;
}
