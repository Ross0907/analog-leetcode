import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteFooter } from '../../components/site-footer';
import { SiteHeader } from '../../components/site-header';
import styles from '../contribute.module.css';

export const metadata: Metadata = {
  title: 'Question submission guide',
  description: 'Write a review-ready analog circuit or HDL question with worked examples and reproducible checks.',
};

export default function QuestionSubmissionGuide() {
  return <>
    <SiteHeader />
    <main className={`shell ${styles.page} ${styles.guidePage}`}>
      <header className={styles.intro}>
        <h1>Question submission guide</h1>
        <p>Give solvers enough information to build a solution and enough evidence for a reviewer to check it.</p>
      </header>
      <nav aria-label="Submission guide sections">
        <a className="button button-small" href="#write">Writing the question</a>
        <a className="button button-small" href="#analog-example">Analog example</a>
        <a className="button button-small" href="#hdl-example">HDL example</a>
        <a className="button button-small" href="#review">Review process</a>
      </nav>

      <section className={styles.card} id="write">
        <h2>Writing the question</h2>
        <ol>
          <li><strong>Title and difficulty.</strong> Name the design task and choose the level that reflects the concepts required.</li>
          <li><strong>Problem statement.</strong> State what the solver builds and what it must do. Assume the solver only has the information in the question.</li>
          <li><strong>Constraints.</strong> List the operating conditions or interface, the allowed range of inputs, and any limits on the design.</li>
          <li><strong>Examples.</strong> Pair a complete input or setup with its expected output. Add boundary cases separately when they clarify the requirements.</li>
          <li><strong>Verification.</strong> Specify how to run the test, where and when to measure, and the exact conditions for passing. Attach a starter schematic or add HDL source if it helps reproduce the task.</li>
        </ol>
      </section>

      <section className={styles.card} id="analog-example">
        <h2>Analog example · Design a half-supply divider</h2>
        <p>Design a passive divider that produces half the supply voltage at an unloaded output.</p>
        <dl className={styles.preview}>
          <dt>Constraints</dt>
          <dd>DC input from 4 V to 6 V. Use two ideal resistors, each from 1 kΩ to 100 kΩ, in series between supply and ground. Measure the junction with an ideal voltmeter.</dd>
          <dt>Input or setup</dt>
          <dd>5.00 V input and two 10 kΩ resistors.</dd>
          <dt>Expected result</dt>
          <dd>2.50 V at the junction. Equal resistances split the supply voltage equally.</dd>
          <dt>Verification</dt>
          <dd>Run a DC operating-point check at 4 V, 5 V, and 6 V. The expected outputs are 2.00 V, 2.50 V, and 3.00 V. Allow 10 mV of absolute error at each voltage.</dd>
        </dl>
        <Link className="button button-primary button-small" href="/contribute?track=analog">Write an analog question</Link>
      </section>

      <section className={styles.card} id="hdl-example">
        <h2>HDL example · Implement a saturating incrementer</h2>
        <p>Implement a combinational module that increments an unsigned input and holds the maximum output when the input is already at that value.</p>
        <dl className={styles.preview}>
          <dt>Constraints</dt>
          <dd>Name the module <code>sat_inc</code>. Use a 4-bit input <code>value</code> and a 4-bit output <code>result</code>. There is no clock or reset. Inputs are unsigned and range from 0 through 15.</dd>
          <dt>Input or setup</dt>
          <dd>Drive <code>value</code> with 14, then with 15.</dd>
          <dt>Expected result</dt>
          <dd><code>result</code> is 15 after each input change. The second input exercises saturation.</dd>
          <dt>Verification</dt>
          <dd>Drive all 16 input values in a testbench. Wait one testbench time unit after each change. Compare the output with the smaller of the input plus one and 15. Fail on any mismatch or unknown output.</dd>
        </dl>
        <Link className="button button-primary button-small" href="/contribute?track=hdl">Write an HDL question</Link>
      </section>

      <section className={styles.card} id="review">
        <h2>Review process</h2>
        <p>Preview the question, check the expected outputs, then submit it for review. Save the receipt shown after submission. Reviewers use the statement and supporting material to decide whether it can be added to the library.</p>
      </section>
    </main>
    <SiteFooter />
  </>;
}
