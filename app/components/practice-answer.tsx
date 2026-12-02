"use client";

import { useState } from "react";
import { parseEngineeringNumber, formatEngineering } from "../../lib/engineering";
import { markPracticeSolved } from "../../lib/practice-progress";
import type { PracticeSolution } from "../../lib/practice-challenges";

type Verdict = { kind: "invalid" } | { kind: "incorrect"; value: number } | { kind: "correct"; value: number; saved: boolean };

function parseAnswer(input: string, unit: string) {
  const normalized = input.trim().replace(/[µμ]/g, "u").replace(/−/g, "-");
  if (unit === "code") {
    if (!/^(?:\d+|0b[01]+)$/i.test(normalized)) return null;
    const code = Number(normalized);
    return Number.isSafeInteger(code) ? code : null;
  }
  const hasUnit = normalized.endsWith(unit);
  const numeric = (hasUnit ? normalized.slice(0, -unit.length).trim() : normalized).replace(/\s+(meg|[tgkmunpf])$/i, "$1");
  return parseEngineeringNumber(hasUnit ? numeric.replace(/M$/, "meg") : numeric);
}

export function PracticeAnswer({ slug, solution }: { slug: string; solution: PracticeSolution }) {
  const [answer, setAnswer] = useState("");
  const [result, setResult] = useState<Verdict | null>(null);
  const code = solution.unit === "code";
  const help = code ? "Enter a whole number in decimal or with a 0b prefix for binary." : `Enter a value in ${solution.unit}. Scientific notation and SI prefixes are accepted.`;
  const format = (value: number) => code ? String(value) : value === 0 ? `0 ${solution.unit}` : formatEngineering(value, solution.unit);

  return <section id="submit-answer" className="practice-answer brief-section" aria-labelledby={`answer-heading-${slug}`}>
    <h2 id={`answer-heading-${slug}`}>Submit your answer</h2>
    <form onSubmit={(event) => {
      event.preventDefault();
      const value = parseAnswer(answer, solution.unit);
      if (value === null) { setResult({ kind: "invalid" }); return; }
      const withinTolerance = code ? value === solution.value : Math.abs(value - solution.value) <= Math.max(1e-12, Math.abs(solution.value) * solution.tolerance);
      setResult(withinTolerance ? { kind: "correct", value, saved: markPracticeSolved(slug) } : { kind: "incorrect", value });
    }}>
      <label htmlFor={`answer-${slug}`}>{solution.quantity}{!code && ` (${solution.unit})`}</label>
      <div><input id={`answer-${slug}`} value={answer} onChange={(event) => { setAnswer(event.target.value); setResult(null); }} placeholder="Your answer" autoComplete="off" required maxLength={40} aria-describedby={`answer-help-${slug}`} aria-invalid={result?.kind === "invalid" || undefined} /><button type="submit">Submit answer</button></div>
      <p id={`answer-help-${slug}`} className="practice-answer-help">{help}</p>
    </form>
    <div className="practice-verdict" role="status" aria-atomic="true" data-verdict={result?.kind}>
      {result?.kind === "correct" && <><strong>Correct.</strong><p>{format(result.value)} matches the target. {result.saved ? "Progress saved in this browser." : "Browser storage is unavailable for progress."}</p></>}
      {result?.kind === "incorrect" && <><strong>Needs work.</strong><p>{format(result.value)} {code ? "does not match the expected code." : "is outside the accepted tolerance. Check the units and sign."}</p></>}
      {result?.kind === "invalid" && <><strong>Check your input.</strong><p>{help}</p></>}
    </div>
    <details><summary>Worked solution</summary><p><strong>{format(solution.value)}</strong></p><p>{solution.explanation}</p><p>{code ? "The code must match exactly." : `Accepted tolerance is ±${solution.tolerance * 100}%.`}</p></details>
  </section>;
}
