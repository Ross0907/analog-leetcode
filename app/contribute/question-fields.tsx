'use client';

import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import { CONTRIBUTION_LIMITS, type ContributionTrack } from '../../lib/contributions';
import { MAX_QUESTION_EXAMPLES, QUESTION_DIFFICULTIES, type QuestionDraft } from './question-draft';
import styles from './contribute.module.css';

const guidance = {
  analog: {
    statement: 'Describe the circuit to design or analyze and the output it should produce.',
    constraints: 'Specify the supply, load, allowed parts and values, and any tolerances. Include units.',
    input: 'Give the stimulus, circuit values, and test conditions for this example.',
    output: 'Give the expected voltage, current, frequency, or waveform with units.',
    verification: 'Name the simulation or bench measurement, where to measure, and the numeric pass limits. Include a corner case if applicable.',
  },
  hdl: {
    statement: 'Describe the module to implement and how its outputs should respond.',
    constraints: 'Specify the module and port names, widths, clock edge, and reset behavior, as applicable.',
    input: 'Give input values or a sequence of clock cycles and input changes.',
    output: 'Give the expected output values and when they become valid.',
    verification: 'Describe the testbench checks and edge cases. Specify exactly when to sample and what counts as a pass.',
  },
};

export function QuestionFields({ track }: { track: ContributionTrack }) {
  const [examples, setExamples] = useState([1]);
  const nextExampleRef = useRef(2);
  const help = guidance[track];

  return <>
    <div className={styles.row}>
      <label className={styles.field}>Question title
        <input name="title" type="text" minLength={3} maxLength={CONTRIBUTION_LIMITS.title} required />
      </label>
      <label className={styles.field}>Difficulty
        <select name="difficulty" defaultValue="Foundation" required>
          {QUESTION_DIFFICULTIES.map(difficulty => <option key={difficulty}>{difficulty}</option>)}
        </select>
      </label>
    </div>
    <div className={styles.field}>
      <label htmlFor="question-statement">Problem statement</label>
      <small id="question-statement-help">{help.statement}</small>
      <textarea id="question-statement" name="statement" rows={5} required minLength={10} maxLength={CONTRIBUTION_LIMITS.body} aria-describedby="question-statement-help" />
    </div>
    <div className={styles.field}>
      <label htmlFor="question-constraints">Constraints</label>
      <small id="question-constraints-help">{help.constraints}</small>
      <textarea id="question-constraints" name="constraints" rows={3} required maxLength={CONTRIBUTION_LIMITS.body} aria-describedby="question-constraints-help" />
    </div>
    <section className={styles.examples} aria-labelledby="question-examples">
      <h2 id="question-examples">Examples</h2>
      {examples.map((id, index) => <fieldset className={styles.example} key={id}>
        <legend>Example {index + 1}</legend>
        <input type="hidden" name="exampleId" value={id} />
        <div className={styles.exampleColumns}>
          <div className={styles.field}>
            <label htmlFor={`question-example-input-${id}`}>Input or setup</label>
            <small id={`question-example-input-help-${id}`}>{help.input}</small>
            <textarea id={`question-example-input-${id}`} name="exampleInput" rows={3} required maxLength={CONTRIBUTION_LIMITS.body} aria-describedby={`question-example-input-help-${id}`} />
          </div>
          <div className={styles.field}>
            <label htmlFor={`question-example-output-${id}`}>Expected result</label>
            <small id={`question-example-output-help-${id}`}>{help.output}</small>
            <textarea id={`question-example-output-${id}`} name="exampleOutput" rows={3} required maxLength={CONTRIBUTION_LIMITS.body} aria-describedby={`question-example-output-help-${id}`} />
          </div>
        </div>
        <label className={styles.field}><span>Explanation <small>(optional)</small></span>
          <textarea name="exampleExplanation" rows={2} maxLength={CONTRIBUTION_LIMITS.body} />
        </label>
        {examples.length > 1 && <button className="button button-small" type="button" onClick={() => setExamples(current => current.filter(item => item !== id))}>
          Remove example {index + 1}
        </button>}
      </fieldset>)}
      {examples.length < MAX_QUESTION_EXAMPLES && <button className="button button-small" type="button" onClick={() => {
        const id = nextExampleRef.current++;
        setExamples(current => [...current, id]);
      }}><Plus size={15} aria-hidden="true" /> Add example</button>}
    </section>
    <div className={styles.field}>
      <label htmlFor="question-verification">Verification</label>
      <small id="question-verification-help">{help.verification}</small>
      <textarea id="question-verification" name="verification" rows={3} required maxLength={CONTRIBUTION_LIMITS.body} aria-describedby="question-verification-help" />
    </div>
  </>;
}

export function QuestionPreview({ draft }: { draft: QuestionDraft }) {
  return <article className={styles.preview} aria-label="Question preview">
    <header>
      <p>{draft.difficulty}</p>
      <h2>{draft.title}</h2>
    </header>
    <p>{draft.statement}</p>
    <h3>Constraints</h3>
    <p>{draft.constraints}</p>
    {draft.examples.map((example, index) => <section key={example.id} className={styles.previewExample}>
      <h3>Example {index + 1}</h3>
      <dl>
        <dt>Input or setup</dt><dd>{example.input}</dd>
        <dt>Expected result</dt><dd>{example.output}</dd>
        {example.explanation && <><dt>Explanation</dt><dd>{example.explanation}</dd></>}
      </dl>
    </section>)}
    <h3>Verification</h3>
    <p>{draft.verification}</p>
  </article>;
}
