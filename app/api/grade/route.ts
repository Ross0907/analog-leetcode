import { and, eq, sql } from "drizzle-orm";
import { getUser } from "../../auth";
import { submissions, userProblemProgress, users } from "../../../db/schema";
import {
  adaptD1RateLimitDatabase,
  consumeD1FixedWindow,
  GRADE_RATE_WINDOW_MS,
  GRADE_RATE_WINDOW_REQUESTS,
  hmacRateLimitSubject,
  pruneExpiredD1RateLimits,
  shouldPruneRateLimitBuckets,
} from "../../../lib/grade-rate-limit.server";
import { readJsonWriteBody, validateJsonWriteRequest, writeJsonResponse as json } from "../../../lib/json-write-request.server";
import { gradeRequestSchema, gradeResultSchema, gradeSolution, type GradeResult } from "../../../lib/grader.server";
import { gradePracticeSubmission } from "../../../lib/practice-grading.server";
import { rankAcceptedSolution } from "../../../lib/solution-ranking.server";

const MAX_BODY_BYTES = 128 * 1024;
const MAX_RATE_BUCKETS = 4_096;
const rateBuckets = new Map<string, { startedAt: number; count: number }>();

export async function POST(request: Request) {
  const requestStarted = performance.now();
  const rejection = validateJsonWriteRequest(request, MAX_BODY_BYTES);
  if (rejection) return rejection;
  const rateLimitResponse = await enforceRateLimit(request);
  if (rateLimitResponse) return rateLimitResponse;

  const body = await readJsonWriteBody(request, MAX_BODY_BYTES);
  if ("response" in body) return body.response;
  const parsed = gradeRequestSchema.safeParse(body.data);
  const grade = parsed.success ? {
    ...parsed.data,
    result: gradeSolution(parsed.data),
    solutionJson: JSON.stringify({ circuitDocument: parsed.data.circuitDocument }),
    verified: true,
  } : gradePracticeSubmission(body.data);
  if (!grade) return json({ error: "Submission schema is invalid." }, 400);

  const { problemSlug, problemVersion, idempotencyKey, result, solutionJson, verified } = grade;
  const runtimeMs = Math.max(0, Math.round(performance.now() - requestStarted));
  const user = await getUser();
  let persisted = false;

  if (user) {
    try {
      // Keep the Cloudflare-only `cloudflare:workers` binding out of the
      // anonymous grading path and portable integration tests.
      const { getDb } = await import("../../../db");
      const db = getDb();
      const existing = await findExistingSubmission(db, user.userId, idempotencyKey);
      if (existing) {
        if (!sameSubmission(existing, problemSlug, problemVersion, solutionJson)) {
          return json({ error: "That idempotency key already belongs to a different submission." }, 409);
        }
        return json({ ...await replayGrade(db, existing, result, user.userId), authenticated: true, persisted: true, replayed: true }, 200);
      }

      const userWrite = db.insert(users).values({
        id: user.userId,
        email: user.email,
        displayName: user.displayName.slice(0, 120),
      }).onConflictDoUpdate({
        target: users.id,
        set: { email: user.email, displayName: user.displayName.slice(0, 120), lastSeenAt: sql`CURRENT_TIMESTAMP` },
      });

      const submissionId = crypto.randomUUID();
      const submissionWrite = db.insert(submissions).values({
        id: submissionId,
        userId: user.userId,
        problemSlug,
        problemVersion,
        status: result.passed ? "accepted" : "rejected",
        solutionJson,
        resultJson: JSON.stringify(result),
        score: result.score,
        runtimeMs,
        graderVersion: result.graderVersion,
        idempotencyKey,
      });

      const verifiedPass = verified && result.passed;
      const progressWrite = db.insert(userProblemProgress).values({
        userId: user.userId,
        problemSlug,
        bestScore: verified ? result.score : 0,
        attemptCount: 1,
        solvedAt: verifiedPass ? sql`CURRENT_TIMESTAMP` : null,
      }).onConflictDoUpdate({
        target: [userProblemProgress.userId, userProblemProgress.problemSlug],
        set: {
          bestScore: sql`MAX(${userProblemProgress.bestScore}, excluded.best_score)`,
          attemptCount: sql`${userProblemProgress.attemptCount} + 1`,
          solvedAt: verifiedPass ? sql`COALESCE(${userProblemProgress.solvedAt}, CURRENT_TIMESTAMP)` : userProblemProgress.solvedAt,
          updatedAt: sql`CURRENT_TIMESTAMP`,
        },
      });

      const rankingWrite = rankAcceptedSolution(db, {
        slug: problemSlug,
        problemVersion,
        userId: user.userId,
        submissionId,
        grade: result,
      });
      // Keep the grade, progress, and verified personal bests in one D1 transaction.
      if (rankingWrite) await db.batch([userWrite, submissionWrite, progressWrite, rankingWrite]);
      else await db.batch([userWrite, submissionWrite, progressWrite]);
      persisted = true;
    } catch (error) {
      // A concurrent retry can win the unique idempotency-key race. Replay it
      // when it is the same request; never increment progress twice.
      try {
        const { getDb } = await import("../../../db");
        const db = getDb();
        const raced = await findExistingSubmission(db, user.userId, idempotencyKey);
        if (raced) {
          if (!sameSubmission(raced, problemSlug, problemVersion, solutionJson)) {
            return json({ error: "That idempotency key already belongs to a different submission." }, 409);
          }
          return json({ ...await replayGrade(db, raced, result, user.userId), authenticated: true, persisted: true, replayed: true }, 200);
        }
      } catch {
        // Fall through to a non-persisted practice result. Do not log user data.
      }
      console.error("grade persistence failed", error instanceof Error ? error.name : "UnknownError");
    }
  }

  return json({ ...result, authenticated: Boolean(user), persisted }, 200);
}

async function enforceRateLimit(request: Request): Promise<Response | null> {
  // Cloudflare strips and supplies this header at the trusted edge. Local
  // previews do not have it and retain a bounded in-process fallback. A header
  // that is present takes the edge path and must have both D1 and a secret.
  const connectingIp = request.headers.get("cf-connecting-ip");
  if (connectingIp === null) return enforceSoftRateLimit("local-preview");

  try {
    const { env } = await import("cloudflare:workers");
    if (!env.DB) throw new Error("D1 rate-limit binding is unavailable.");

    const now = Date.now();
    const subjectHash = await hmacRateLimitSubject(connectingIp, env.RATE_LIMIT_HMAC_SECRET);
    const softLimit = enforceSoftRateLimit(subjectHash);
    if (softLimit) return softLimit;

    const database = adaptD1RateLimitDatabase(env.DB);
    const decision = await consumeD1FixedWindow(database, {
      subjectHash,
      nowMs: now,
      windowMs: GRADE_RATE_WINDOW_MS,
      maxRequests: GRADE_RATE_WINDOW_REQUESTS,
    });

    // Deterministic sampling avoids a cleanup query on every request while
    // bounding retention of expired pseudonymous buckets.
    if (shouldPruneRateLimitBuckets(subjectHash)) {
      await pruneExpiredD1RateLimits(database, now);
    }

    if (decision.allowed) return null;
    return json(
      { error: "Too many grading requests. Try again shortly." },
      429,
      { "retry-after": String(decision.retryAfterSeconds) },
    );
  } catch (error) {
    console.error("grade rate limiter unavailable", error instanceof Error ? error.name : "UnknownError");
    return json(
      { error: "Grading is temporarily unavailable. Try again shortly." },
      503,
      { "retry-after": "30" },
    );
  }
}

function enforceSoftRateLimit(subject: string): Response | null {
  const now = Date.now();
  const current = rateBuckets.get(subject);
  if (!current || now - current.startedAt >= GRADE_RATE_WINDOW_MS) {
    if (!current && rateBuckets.size >= MAX_RATE_BUCKETS) evictRateBucket(now);
    rateBuckets.set(subject, { startedAt: now, count: 1 });
    return null;
  }
  current.count += 1;
  if (current.count <= GRADE_RATE_WINDOW_REQUESTS) return null;
  const retryAfter = Math.max(1, Math.ceil((GRADE_RATE_WINDOW_MS - (now - current.startedAt)) / 1_000));
  return json({ error: "Too many grading requests. Try again shortly." }, 429, { "retry-after": String(retryAfter) });
}

function evictRateBucket(now: number) {
  for (const [key, bucket] of rateBuckets) {
    if (now - bucket.startedAt >= GRADE_RATE_WINDOW_MS) rateBuckets.delete(key);
  }
  if (rateBuckets.size >= MAX_RATE_BUCKETS) {
    const oldest = rateBuckets.keys().next().value as string | undefined;
    if (oldest) rateBuckets.delete(oldest);
  }
}

type GradeDatabase = ReturnType<typeof import("../../../db")["getDb"]>;

async function findExistingSubmission(db: GradeDatabase, userId: string, idempotencyKey: string) {
  return (await db.select({
    id: submissions.id,
    problemSlug: submissions.problemSlug,
    problemVersion: submissions.problemVersion,
    status: submissions.status,
    graderVersion: submissions.graderVersion,
    solutionJson: submissions.solutionJson,
    resultJson: submissions.resultJson,
  }).from(submissions).where(and(
    eq(submissions.userId, userId),
    eq(submissions.idempotencyKey, idempotencyKey),
  )).limit(1))[0];
}

function sameSubmission(
  existing: NonNullable<Awaited<ReturnType<typeof findExistingSubmission>>>,
  problemSlug: string,
  problemVersion: number,
  solutionJson: string,
) {
  return existing.problemSlug === problemSlug &&
    existing.problemVersion === problemVersion &&
    existing.solutionJson === solutionJson;
}

function storedGrade(resultJson: string, fallback: GradeResult): GradeResult {
  try {
    const parsed = gradeResultSchema.safeParse(JSON.parse(resultJson));
    return parsed.success ? parsed.data : fallback;
  } catch {
    return fallback;
  }
}

async function replayGrade(db: GradeDatabase, existing: NonNullable<Awaited<ReturnType<typeof findExistingSubmission>>>, current: GradeResult, userId: string) {
  const previous = storedGrade(existing.resultJson, current);
  // An exact retry can add ranking metrics to an older accepted row under the
  // same grader version without creating another attempt.
  if (previous.ranking || !current.ranking || !previous.passed || !current.passed ||
      existing.status !== "accepted" || existing.graderVersion !== current.graderVersion) return previous;
  const updated = { ...previous, ranking: current.ranking };
  const rankingWrite = rankAcceptedSolution(db, {
    slug: existing.problemSlug,
    problemVersion: existing.problemVersion,
    userId,
    submissionId: existing.id,
    grade: updated,
  });
  if (!rankingWrite) return previous;
  try {
    await db.batch([db.update(submissions).set({ resultJson: JSON.stringify(updated) }).where(eq(submissions.id, existing.id)), rankingWrite]);
    return updated;
  } catch (error) {
    console.error("solution ranking replay unavailable", error instanceof Error ? error.name : "UnknownError");
    return previous;
  }
}
