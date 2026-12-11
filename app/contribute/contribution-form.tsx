'use client';

import Link from 'next/link';
import { BookOpen, CheckCircle2, Eye, FileQuestion, Paperclip, Send, Wrench } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { clearStagedAnalogContributionCircuit, readStagedAnalogContributionCircuit } from '../../lib/analog-contribution-draft';
import { CONTRIBUTION_LIMITS, type ContributionKind, type ContributionTrack } from '../../lib/contributions';
import { formatQuestionBody, readQuestionDraft, type QuestionDraft } from './question-draft';
import { QuestionFields, QuestionPreview } from './question-fields';
import styles from './contribute.module.css';

type Problem = { slug: string; title: string };
type FormProps = {
  problems: Record<ContributionTrack, Problem[]>;
  initialKind: ContributionKind;
  initialTrack: ContributionTrack;
  initialProblem: string;
  useCircuitDraft: boolean;
};
type CircuitAttachment = { kind: ContributionKind; problemSlug?: string; name: string; source: string };

function validatedQuestion(form: HTMLFormElement) {
  for (const field of form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input[required], textarea[required]')) {
    if (!field.willValidate) continue;
    const minimum = Math.max(1, field.minLength);
    field.setCustomValidity(field.value.trim().length < minimum
      ? minimum === 1 ? 'Fill in this field.' : `Enter at least ${minimum} characters.`
      : '');
  }
  return form.reportValidity() ? readQuestionDraft(new FormData(form)) : null;
}

const subscribeHydration = () => () => {};

export function ContributionForm({ problems, initialKind, initialTrack, initialProblem, useCircuitDraft }: FormProps) {
  const [kind, setKind] = useState(initialKind);
  const [track, setTrack] = useState(initialTrack);
  const hydrated = useSyncExternalStore(subscribeHydration, () => true, () => false);
  const [problemSlug, setProblemSlug] = useState(initialProblem);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<string | null>(null);
  const [stagedCircuit, setStagedCircuit] = useState<string | null>(null);
  const [draftMissing, setDraftMissing] = useState(false);
  const [circuitFile, setCircuitFile] = useState<CircuitAttachment | null>(null);
  const [fileError, setFileError] = useState('');
  const [readingFile, setReadingFile] = useState(false);
  const [preview, setPreview] = useState<{ draft: QuestionDraft; sourceLabel: string } | null>(null);
  const attemptRef = useRef<{ body: string; id: string } | null>(null);
  const receiptHeadingRef = useRef<HTMLHeadingElement>(null);
  const previewHeadingRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const question = kind === 'question';
  const draftProblem = initialKind === 'solution' ? initialProblem : undefined;
  const attachmentProblem = question ? undefined : problemSlug;
  const matchesCircuitDraft = useCircuitDraft && track === 'analog' && kind === initialKind && attachmentProblem === draftProblem;
  const attachment = track !== 'analog' ? null
    : circuitFile?.kind === kind && circuitFile.problemSlug === attachmentProblem ? circuitFile
    : matchesCircuitDraft && stagedCircuit ? { name: 'Current CircuitJS schematic', source: stagedCircuit } : null;

  useEffect(() => {
    if (receipt) receiptHeadingRef.current?.focus();
  }, [receipt]);
  useEffect(() => {
    if (preview) previewHeadingRef.current?.focus();
  }, [preview]);

  useEffect(() => {
    if (!useCircuitDraft) return;
    const timer = window.setTimeout(() => {
      const circuit = readStagedAnalogContributionCircuit(initialKind, draftProblem);
      setStagedCircuit(circuit);
      setDraftMissing(!circuit);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [useCircuitDraft, initialKind, draftProblem]);

  function removeAttachment() {
    if (matchesCircuitDraft && stagedCircuit) {
      clearStagedAnalogContributionCircuit(initialKind, draftProblem, stagedCircuit);
      setStagedCircuit(null);
    }
    setCircuitFile(null);
    setFileError('');
    if (matchesCircuitDraft) setDraftMissing(false);
  }

  async function attachCircuitFile(file: File) {
    setFileError('');
    setReadingFile(true);
    try {
      // A valid UTF-8 file can use at most three bytes per UTF-16 code unit plus a BOM.
      const tooLarge = `Circuit files can contain up to ${CONTRIBUTION_LIMITS.source.toLocaleString()} characters.`;
      if (file.size > CONTRIBUTION_LIMITS.source * 3 + 3) throw new Error(tooLarge);
      const source = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()).trim();
      if (!source || source.includes('\0')) throw new Error('Choose a nonempty UTF-8 circuit or netlist file.');
      if (source.length > CONTRIBUTION_LIMITS.source) throw new Error(tooLarge);
      setCircuitFile({ kind, problemSlug: attachmentProblem, name: file.name, source });
      if (matchesCircuitDraft) setDraftMissing(false);
    } catch (cause) {
      setFileError(cause instanceof Error && !(cause instanceof TypeError) ? cause.message : 'Choose a readable UTF-8 circuit or netlist file.');
    } finally {
      setReadingFile(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || readingFile) return;
    const form = event.currentTarget;
    const draft = question ? validatedQuestion(form) : null;
    if (question && !draft) return;
    const values = new FormData(form);
    const source = attachment?.source ?? String(values.get('source') ?? '').trim();
    const payload = {
      kind, track,
      ...(draft ? { title: draft.title } : { problemSlug }),
      body: draft ? formatQuestionBody(draft) : String(values.get('body') ?? '').trim(),
      ...(source ? { source } : {}),
    };
    if (payload.body.length > CONTRIBUTION_LIMITS.body) {
      setError(`Shorten the question to ${CONTRIBUTION_LIMITS.body.toLocaleString()} characters across all sections, including labels. It currently uses ${payload.body.length.toLocaleString()}.`);
      return;
    }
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
        removeAttachment();
        setPreview(null);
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

  function previewQuestion() {
    const form = formRef.current;
    if (!form) return;
    const draft = validatedQuestion(form);
    if (!draft) return;
    const source = String(new FormData(form).get('source') ?? '').trim();
    setError('');
    setPreview({ draft, sourceLabel: attachment?.name ?? (source ? 'Source text' : '') });
  }

  function editQuestion() {
    setError('');
    setPreview(null);
    window.requestAnimationFrame(() => formRef.current?.querySelector<HTMLInputElement>('input[name="title"]')?.focus());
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
    <form ref={formRef} className={styles.card} action="/api/contributions" method="post" onSubmit={submit} onInput={event => {
      const field = event.target;
      if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.setCustomValidity('');
    }}>
      <fieldset className={styles.fields} disabled={pending || readingFile}>
        <fieldset className={styles.kind}>
          <legend>Contribution type</legend>
          <div className={styles.kindOptions}>
            <label>
              <input type="radio" name="kind" value="question" checked={question} onChange={() => { setKind('question'); setPreview(null); setError(''); setFileError(''); }} />
              <FileQuestion size={17} aria-hidden="true" /> Question
            </label>
            <label>
              <input type="radio" name="kind" value="solution" checked={!question} onChange={() => { setKind('solution'); setPreview(null); setError(''); setFileError(''); }} />
              <Wrench size={17} aria-hidden="true" /> Solution
            </label>
          </div>
        </fieldset>

        <div className={styles.row}>
          <label className={styles.field}>Track
            <select value={track} disabled={!hydrated} onChange={event => { setTrack(event.target.value === 'hdl' ? 'hdl' : 'analog'); setProblemSlug(''); setPreview(null); setError(''); setFileError(''); }}>
              <option value="analog">Analog circuits</option>
              <option value="hdl">HDL</option>
            </select>
          </label>
          {!question && <label className={styles.field}>Problem
            <select value={problemSlug} onChange={event => { setProblemSlug(event.target.value); setFileError(''); }} required>
              <option value="" disabled>Select a problem</option>
              {problems[track].map(problem => <option key={problem.slug} value={problem.slug}>{problem.title}</option>)}
            </select>
          </label>}
        </div>

        <fieldset className={styles.fields} hidden={!question || Boolean(preview)} disabled={!question}>
          <QuestionFields track={track} />
        </fieldset>
        <fieldset className={styles.fields} hidden={question} disabled={question}>
          <div className={styles.field}>
            <label htmlFor="contribution-body">Solution walkthrough</label>
            <textarea id="contribution-body" name="body" rows={8} minLength={10} maxLength={CONTRIBUTION_LIMITS.body} required aria-describedby="contribution-body-help" />
            <small id="contribution-body-help">Explain your approach and include the calculations, tests, or measurements that verify it.</small>
          </div>
        </fieldset>

        <div className={styles.field} hidden={Boolean(preview)}>
          {question && <h2 className={styles.sectionTitle}>Supporting material <small>(optional)</small></h2>}
          <label className={styles.field} hidden={track !== 'analog' || Boolean(attachment)}><span>Circuit text or netlist <small>(optional)</small></span>
            <textarea className={styles.source} name="source" rows={4} maxLength={CONTRIBUTION_LIMITS.source} spellCheck={false} disabled={track !== 'analog' || Boolean(attachment)} />
          </label>
          <label className={styles.field} hidden={track !== 'hdl'}><span>Verilog, SystemVerilog, or testbench <small>(optional)</small></span>
            <textarea className={styles.source} name="source" rows={4} maxLength={CONTRIBUTION_LIMITS.source} spellCheck={false} disabled={track !== 'hdl'} />
          </label>
          {track === 'analog' && (attachment ? <div className={styles.attachment}>
            <span role="status"><Paperclip size={16} aria-hidden="true" /> {attachment.name} attached</span>
            <button className="button button-small" type="button" onClick={removeAttachment}>Remove attachment</button>
          </div> : <div className={styles.field}>
            <label htmlFor="contribution-circuit-file">Attach circuit file <small>(optional)</small></label>
            <input id="contribution-circuit-file" type="file" accept=".circuitjs,.txt,.xml,.cir,.ckt,.net,.netlist,.sp,.spice,text/plain,application/xml" aria-describedby="circuit-file-help" onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void attachCircuitFile(file);
            }} />
            <small id="circuit-file-help">CircuitJS exports and SPICE netlists up to {CONTRIBUTION_LIMITS.source.toLocaleString()} characters.</small>
          </div>)}
          {fileError && <p className={styles.error} role="alert">{fileError}</p>}
          {matchesCircuitDraft && draftMissing && <small role="status">The schematic from the editor is unavailable. Attach a file or paste the circuit text.</small>}
        </div>
        {preview && <section className={styles.review} aria-labelledby="question-preview-heading">
          <h2 id="question-preview-heading" ref={previewHeadingRef} tabIndex={-1}>Preview your question</h2>
          <QuestionPreview draft={preview.draft} />
          {preview.sourceLabel && <p className={styles.previewAttachment}>
            <Paperclip size={15} aria-hidden="true" /> {preview.sourceLabel} included for review
          </p>}
        </section>}
      </fieldset>

      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.actions}>
        {question && <button className="button" type="button" disabled={pending || readingFile} onClick={preview ? editQuestion : previewQuestion}>
          {!preview && <Eye size={17} aria-hidden="true" />} {preview ? 'Edit question' : 'Preview question'}
        </button>}
        <button className="button button-primary" type="submit" disabled={pending || readingFile}><Send size={17} aria-hidden="true" />{pending ? 'Submitting…' : question ? 'Submit question' : 'Submit solution'}</button>
        <p role="status">{pending ? 'Sending your contribution.' : readingFile ? 'Reading the circuit file.' : 'Submissions go to the AnaCode review queue.'}</p>
      </div>
    </form>

    <aside className={styles.guide} aria-labelledby="guide-heading">
      <BookOpen size={19} aria-hidden="true" />
      <h2 id="guide-heading">{question ? 'Submission guide' : 'Make it reproducible'}</h2>
      {question ? <ul>
        <li>{track === 'hdl' ? 'Define the interface, timing, and reset behavior.' : 'Define the circuit, operating conditions, and units.'}</li>
        <li>Give at least one worked input and expected result.</li>
        <li>Explain how a reviewer can verify the answer.</li>
      </ul> : <ul>
        <li>{track === 'hdl' ? 'Reset and clock assumptions, and any edge cases you tested' : 'Component values, units, and simulation settings'}</li>
        <li>The expected result and what you measured</li>
      </ul>}
      {question && <Link href={`/contribute/guide#${track}-example`} target="_blank" rel="noopener">Read the guide and examples (opens in a new tab)</Link>}
    </aside>
  </div>;
}
