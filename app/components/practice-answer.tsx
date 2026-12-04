"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { signInPath } from "../../lib/auth-policy";
import { parseEngineeringNumber, formatEngineering } from "../../lib/engineering";
import { markPracticeSolved } from "../../lib/practice-progress";
import type { PracticeSolution } from "../../lib/practice-challenges";

type GradeReceipt = { passed: boolean; persisted: boolean; authenticated: boolean; error?: string };
type Verdict = { kind: "invalid" } | { kind: "error"; message: string } | {
  kind: "correct" | "incorrect";
  value: number;
  receipt: GradeReceipt;
  solvedLocally: boolean;
};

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

export function PracticeAnswer({ slug, solution, open = true, focusOnOpen = false }: {
  slug: string;
  solution: PracticeSolution;
  open?: boolean;
  focusOnOpen?: boolean;
}) {
  const [answer, setAnswer] = useState("");
  const [result, setResult] = useState<Verdict | null>(null);
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const retryRef = useRef<{ value: number; key: string } | null>(null);
  const code = solution.unit === "code";
  const help = code ? "Enter a whole number in decimal or with a 0b prefix for binary." : `Enter a value in ${solution.unit}. Scientific notation and SI prefixes are accepted.`;
  const format = (value: number) => code ? String(value) : value === 0 ? `0 ${solution.unit}` : formatEngineering(value, solution.unit);

  useEffect(() => {
    if (open && focusOnOpen) inputRef.current?.focus();
  }, [open, focusOnOpen]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const value = parseAnswer(answer, solution.unit);
    if (value === null) { setResult({ kind: "invalid" }); return; }

    const attempt = retryRef.current?.value === value ? retryRef.current : { value, key: crypto.randomUUID() };
    retryRef.current = attempt;
    setPending(true);
    setResult(null);
    try {
      const response = await fetch("/api/grade", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ problemSlug: slug, problemVersion: 1, idempotencyKey: attempt.key, answer: value }),
        signal: AbortSignal.timeout(15_000),
      });
      const receipt = await response.json().catch(() => null) as GradeReceipt | null;
      if (response.status === 409) retryRef.current = null;
      if (!response.ok || !receipt || typeof receipt.passed !== "boolean") {
        throw new Error(receipt?.error || "The answer could not be checked. Try again.");
      }
      if (receipt.persisted || !receipt.authenticated) retryRef.current = null;
      setResult({ kind: receipt.passed ? "correct" : "incorrect", value, receipt, solvedLocally: receipt.passed && markPracticeSolved(slug) });
    } catch (error) {
      setResult({ kind: "error", message: error instanceof Error ? error.message : "The answer could not be checked. Try again." });
    } finally {
      setPending(false);
    }
  }

  const receipt = result && "receipt" in result ? result.receipt : null;
  return <section id="submit-answer" className="practice-answer" hidden={!open} aria-labelledby={`answer-heading-${slug}`}>
    <h2 id={`answer-heading-${slug}`}>Submit your answer</h2>
    <form onSubmit={submit}>
      <label htmlFor={`answer-${slug}`}>{solution.quantity}{!code && ` (${solution.unit})`}</label>
      <div><input ref={inputRef} id={`answer-${slug}`} value={answer} onChange={(event) => { setAnswer(event.target.value); setResult(null); }} placeholder="Your answer" autoComplete="off" required maxLength={40} disabled={pending} aria-describedby={`answer-help-${slug}`} aria-invalid={result?.kind === "invalid" || undefined} /><button type="submit" disabled={pending}>{pending ? "Checking…" : "Submit answer"}</button></div>
      <p id={`answer-help-${slug}`} className="practice-answer-help">{help}</p>
    </form>
    <div className="practice-verdict" role="status" aria-atomic="true" data-verdict={result?.kind}>
      {result?.kind === "correct" && <><strong>Correct.</strong><p>{format(result.value)} matches the target.</p></>}
      {result?.kind === "incorrect" && <><strong>Needs work.</strong><p>{format(result.value)} {code ? "does not match the expected code." : "is outside the accepted tolerance. Check the units and sign."}</p></>}
      {result?.kind === "invalid" && <><strong>Check your input.</strong><p>{help}</p></>}
      {result?.kind === "error" && <p>{result.message}</p>}
      {receipt?.persisted ? <p>Saved to your submission history.</p>
        : receipt?.authenticated ? <p>Submit again to retry saving this attempt.</p>
        : result?.kind === "correct" && <p>{result.solvedLocally ? "Progress saved in this browser." : "Browser storage is unavailable for progress."}</p>}
      {receipt && !receipt.authenticated && <Link className="grade-ranking-link" href={signInPath(`/problems/${slug}`)} target="_blank" rel="noopener" prefetch={false}>Sign in to save future attempts (new tab)</Link>}
    </div>
    <details><summary>Worked solution</summary><p><strong>{format(solution.value)}</strong></p><p>{solution.explanation}</p><p>{code ? "The code must match exactly." : `Accepted tolerance is ±${solution.tolerance * 100}%.`}</p></details>
  </section>;
}
