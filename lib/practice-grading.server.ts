import { z } from "zod";
import { getChallenge } from "./challenges";
import { formatEngineering } from "./engineering";
import type { GradeResult } from "./grader.server";

const practiceEnvelope = {
  problemSlug: z.string().min(1).max(128),
  problemVersion: z.literal(1),
  idempotencyKey: z.uuid(),
};

const practiceRequestSchema = z.union([
  z.strictObject({ ...practiceEnvelope, answer: z.number() }),
  z.strictObject({
    ...practiceEnvelope,
    simulation: z.strictObject({
      circuit: z.string().min(3).max(65_536).refine(text =>
        /^\s*(?:\$[ \t]|<cir(?:\s|>))/.test(text) && !/\0|<!DOCTYPE|<!ENTITY/i.test(text)),
      checks: z.array(z.strictObject({ id: z.string().min(1).max(64), value: z.number().nullable() })).min(1).max(32),
    }),
  }),
]);

type PracticeGrade = {
  problemSlug: string;
  problemVersion: 1;
  idempotencyKey: string;
  result: GradeResult;
  solutionJson: string;
  verified: boolean;
};

export function gradePracticeSubmission(input: unknown): PracticeGrade | null {
  const request = practiceRequestSchema.safeParse(input);
  if (!request.success) return null;
  const data = request.data;
  const { problemSlug, problemVersion, idempotencyKey } = data;
  const challenge = getChallenge(problemSlug);
  if (!challenge?.available || challenge.judge) return null;
  const envelope = { problemSlug, problemVersion, idempotencyKey };

  if ("answer" in data) {
    const solution = challenge.solution;
    if (!solution) return null;
    const code = solution.unit === "code";
    if (code && (!Number.isSafeInteger(data.answer) || data.answer < 0)) return null;
    const tolerance = Math.max(1e-12, Math.abs(solution.value) * solution.tolerance);
    const passed = code ? data.answer === solution.value : Math.abs(data.answer - solution.value) <= tolerance;
    return {
      ...envelope,
      verified: true,
      solutionJson: JSON.stringify({ answer: data.answer }),
      result: {
        passed,
        score: passed ? 100 : 0,
        summary: passed ? "The answer matches the target." : code ? "The code does not match the expected value." : "The answer is outside the accepted tolerance.",
        diagnostics: [{ label: solution.quantity, value: code ? String(data.answer) : formatValue(data.answer, solution.unit), passed }],
        graderVersion: "numerical-answer-v1",
      },
    };
  }

  if (challenge.solution || !challenge.designChecks?.length) return null;
  const byId = new Map(data.simulation.checks.map(({ id, value }) => [id, value]));
  const checks = challenge.designChecks;
  if (byId.size !== data.simulation.checks.length || byId.size !== checks.length || checks.some(({ id }) => !byId.has(id))) {
    return null;
  }

  const measurements = checks.map(({ id }) => ({ id, value: byId.get(id) ?? null }));
  const diagnostics = checks.map(({ label, min, max, unit }, index) => {
    const { value } = measurements[index];
    return {
      label,
      value: value === null ? "Measurement unavailable" : formatValue(value, unit),
      passed: value !== null && value >= min && value <= max,
    };
  });
  const passedChecks = diagnostics.filter(check => check.passed).length;
  const passed = passedChecks === diagnostics.length;
  return {
    ...envelope,
    verified: false,
    solutionJson: JSON.stringify({ simulation: { circuit: data.simulation.circuit, checks: measurements } }),
    result: {
      passed,
      score: Math.round(100 * passedChecks / diagnostics.length),
      summary: passed ? "The submitted browser measurements meet every target." : "One or more browser measurements missed a target or were unavailable.",
      diagnostics,
      graderVersion: "browser-circuit-v1",
    },
  };
}

function formatValue(value: number, unit: string): string {
  return value === 0 ? `0 ${unit}`.trim() : formatEngineering(value, unit);
}
