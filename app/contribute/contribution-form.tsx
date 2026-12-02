'use client';

import Link from 'next/link';
import { Braces, CheckCircle2, FileQuestion, Send, Wrench } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CONTRIBUTION_LIMITS, type ContributionKind, type ContributionTrack } from '../../lib/contributions';
import styles from './contribute.module.css';

type Problem = { slug: string; title: string };
type FormProps = {
  problems: Record<ContributionTrack, Problem[]>;
  initialKind: ContributionKind;
  initialTrack: ContributionTrack;
  initialProblem: string;
};

export function ContributionForm({ problems, initialKind, initialTrack, initialProblem }: FormProps) {
  const [kind, setKind] = useState(initialKind);
  const [track, setTrack] = useState(initialTrack);
  const [problemSlug, setProblemSlug] = useState(initialProblem);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<string | null>(null);
  const attemptRef = useRef<{ body: string; id: string } | null>(null);
  const receiptHeadingRef = useRef<HTMLHeadingElement>(null);
  const question = kind === 'question';

  useEffect(() => {
    if (receipt) receiptHeadingRef.current?.focus();
  }, [receipt]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const values = new FormData(event.currentTarget);
    const source = String(values.get('source') ?? '').trim();
    const payload = {
      kind, track,
      ...(question ? { title: String(values.get('title') ?? '').trim() } : { problemSlug }),
      body: String(values.get('body') ?? '').trim(),
      ...(source ? { source } : {}),
    };
    const body = JSON.stringify(payload);
    if (attemptRef.current?.body !== body) attemptRef.current = { body, id: crypto.randomUUID() };
    setError('');
    setPending(true);
    try {
      const response = await fetch('/api/contributions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, submissionId: attemptRef.current.id }),
      });
      const result = await response.json().catch(() => null) as { id?: unknown; status?: unknown; error?: unknown } | null;
      if (response.ok && result?.status === 'pending' && typeof result.id === 'string') {
        setReceipt(result.id);
      } else {
        if (response.status === 409) attemptRef.current = null;
        setError(typeof result?.error === 'string' ? result.error : 'AnaCode could not confirm receipt. Try submitting again.');
      }
    } catch {
      setError('AnaCode could not confirm receipt. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  if (receipt) return <section className={`${styles.card} ${styles.receipt}`} aria-labelledby="receipt-heading">
    <CheckCircle2 size={26} aria-hidden="true" />
    <h2 id="receipt-heading" ref={receiptHeadingRef} tabIndex={-1}>{question ? 'Question' : 'Solution'} submitted</h2>
    <p>Your submission is pending review. Keep this reference if you need to follow up.</p>
    <code>{receipt}</code>
    <div className={styles.receiptActions}>
      <button className="button button-dark" type="button" onClick={() => { attemptRef.current = null; setReceipt(null); }}>Submit another</button>
      <Link className="button" href={problemSlug && !question ? `${track === 'analog' ? '/problems' : '/hdl'}/${problemSlug}` : track === 'analog' ? '/problems' : '/hdl'}>
        {problemSlug && !question ? 'Back to problem' : 'Browse problems'}
      </Link>
    </div>
  </section>;

  return <div className={styles.layout}>
    <form className={styles.card} action="/api/contributions" method="post" onSubmit={submit}>
      <fieldset className={styles.fields} disabled={pending}>
        <fieldset className={styles.kind}>
          <legend>Contribution type</legend>
          <div className={styles.kindOptions}>
            <label>
              <input type="radio" name="kind" value="question" checked={question} onChange={() => { setKind('question'); setError(''); }} />
              <FileQuestion size={17} aria-hidden="true" /> Question
            </label>
            <label>
              <input type="radio" name="kind" value="solution" checked={!question} onChange={() => { setKind('solution'); setError(''); }} />
              <Wrench size={17} aria-hidden="true" /> Solution
            </label>
          </div>
        </fieldset>

        <div className={styles.row}>
          <label className={styles.field}>Track
            <select value={track} onChange={event => { setTrack(event.target.value === 'hdl' ? 'hdl' : 'analog'); setProblemSlug(''); setError(''); }}>
              <option value="analog">Analog circuits</option>
              <option value="hdl">HDL</option>
            </select>
          </label>
          {question ? <label className={styles.field}>Question title
            <input name="title" type="text" minLength={3} maxLength={CONTRIBUTION_LIMITS.title} required />
          </label> : <label className={styles.field}>Problem
            <select value={problemSlug} onChange={event => setProblemSlug(event.target.value)} required>
              <option value="" disabled>Select a problem</option>
              {problems[track].map(problem => <option key={problem.slug} value={problem.slug}>{problem.title}</option>)}
            </select>
          </label>}
        </div>

        <div className={styles.field}>
          <label htmlFor="contribution-body">{question ? 'Problem statement' : 'Solution walkthrough'}</label>
          <textarea id="contribution-body" name="body" rows={8} minLength={10} maxLength={CONTRIBUTION_LIMITS.body} required aria-describedby="contribution-body-help" />
          <small id="contribution-body-help">{question ? 'State the goal, constraints, and how the answer can be checked.' : 'Explain your approach and include the calculations, tests, or measurements that verify it.'}</small>
        </div>

        <label className={styles.field}><span>{track === 'hdl' ? 'Verilog, SystemVerilog, or testbench' : 'Circuit text or netlist'} <small>(optional)</small></span>
          <textarea className={styles.source} name="source" rows={4} maxLength={CONTRIBUTION_LIMITS.source} spellCheck={false} />
        </label>
      </fieldset>

      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.actions}>
        <button className="button button-primary" type="submit" disabled={pending}><Send size={17} aria-hidden="true" />{pending ? 'Submitting…' : question ? 'Submit question' : 'Submit solution'}</button>
        <p role="status">{pending ? 'Sending your contribution.' : 'Submissions go to the AnaCode review queue.'}</p>
      </div>
    </form>

    <aside className={styles.guide} aria-labelledby="guide-heading">
      <Braces size={19} aria-hidden="true" />
      <h2 id="guide-heading">{question ? 'What to include' : 'Make it reproducible'}</h2>
      {question ? <ul>
        <li>{track === 'hdl' ? 'Module ports, widths, and timing requirements' : 'Circuit inputs, component limits, and target outputs'}</li>
        <li>At least one example with the expected result</li>
        <li>A test or measurement that checks the result</li>
      </ul> : <ul>
        <li>{track === 'hdl' ? 'Reset and clock assumptions, and any edge cases you tested' : 'Component values, units, and simulation settings'}</li>
        <li>The expected result and what you measured</li>
      </ul>}
      {question && track === 'analog' && <Link href="/problems/new">Open the analog authoring template</Link>}
    </aside>
  </div>;
}
