import { eq } from "drizzle-orm";
import { z } from "zod";
import { getUser } from "../../auth";
import { contributions } from "../../../db/schema";
import { liveChallenges } from "../../../lib/challenges";
import { CONTRIBUTION_LIMITS } from "../../../lib/contributions";
import { adaptD1RateLimitDatabase, consumeD1FixedWindow, hmacRateLimitSubject, pruneExpiredD1RateLimits, shouldPruneRateLimitBuckets } from "../../../lib/grade-rate-limit.server";
import { HDL_CHALLENGES } from "../../../lib/hdl-challenges";
import { readJsonWriteBody, validateJsonWriteRequest, writeJsonResponse as json } from "../../../lib/json-write-request.server";

const MAX_BODY_BYTES = 128 * 1024;
const RATE_WINDOW_MS = 60 * 60 * 1_000;
const RATE_WINDOW_REQUESTS = 8;

const title = z.string().trim().min(3).max(CONTRIBUTION_LIMITS.title).regex(/^[^\r\n\0]+$/u);
const common = {
  track: z.enum(["analog", "hdl"]),
  body: z.string().trim().min(10).max(CONTRIBUTION_LIMITS.body),
  source: z.string().trim().max(CONTRIBUTION_LIMITS.source).optional(),
  submissionId: z.uuidv4().transform((value) => value.toLowerCase()).optional(),
};
const requestSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...common, kind: z.literal("question"), title }),
  z.strictObject({ ...common, kind: z.literal("solution"), title: title.optional(), problemSlug: z.string().trim().min(1).max(96) }),
]);

export async function POST(request: Request) {
  const rejection = validateJsonWriteRequest(request, MAX_BODY_BYTES);
  if (rejection) return rejection;
  const body = await readJsonWriteBody(request, MAX_BODY_BYTES);
  if ("response" in body) return body.response;
  const parsed = requestSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "Check the required fields and text limits, then try again." }, 400);

  const input = parsed.data;
  const problem = input.kind === "solution"
    ? (input.track === "analog" ? liveChallenges : HDL_CHALLENGES).find((item) => item.slug === input.problemSlug)
    : null;
  if (input.kind === "solution" && !problem) return json({ error: "Choose a problem in the selected track." }, 400);

  try {
    const connectingIp = request.headers.get("cf-connecting-ip");
    if (connectingIp !== null) {
      const { env } = await import("cloudflare:workers");
      if (!env.DB) throw new Error("D1 rate-limit binding is unavailable.");
      const database = adaptD1RateLimitDatabase(env.DB);
      const subjectHash = await hmacRateLimitSubject(connectingIp, env.RATE_LIMIT_HMAC_SECRET, "contribution");
      const now = Date.now();
      const decision = await consumeD1FixedWindow(database, { subjectHash, nowMs: now, windowMs: RATE_WINDOW_MS, maxRequests: RATE_WINDOW_REQUESTS });
      if (shouldPruneRateLimitBuckets(subjectHash)) await pruneExpiredD1RateLimits(database, now);
      if (!decision.allowed) return json({ error: "Too many contributions. Try again later." }, 429, { "retry-after": String(decision.retryAfterSeconds) });
    }

    const user = await getUser();
    const { getDb } = await import("../../../db");
    const db = getDb();
    const values = {
      kind: input.kind,
      track: input.track,
      title: input.title ?? `Solution for ${problem?.title}`,
      problemSlug: problem?.slug ?? null,
      body: input.body,
      source: input.source || null,
      userId: user?.userId ?? null,
      submissionId: input.submissionId ?? null,
    };
    const [created] = await db.insert(contributions).values({ ...values, id: crypto.randomUUID() })
      .onConflictDoNothing({ target: contributions.submissionId }).returning({ id: contributions.id });
    if (created) return json({ id: created.id, status: "pending" }, 201);
    if (!input.submissionId) throw new Error("Contribution insert returned no receipt.");
    const [existing] = await db.select().from(contributions).where(eq(contributions.submissionId, input.submissionId)).limit(1);
    if (!existing) throw new Error("Contribution retry returned no receipt.");
    if (existing.userId !== values.userId || existing.kind !== values.kind || existing.track !== values.track ||
      existing.title !== values.title || existing.problemSlug !== values.problemSlug ||
      existing.body !== values.body || existing.source !== values.source) {
      return json({ error: "This submission ID was already used. Submit again with a new ID." }, 409);
    }
    return json({ id: existing.id, status: "pending" }, 200);
  } catch (error) {
    console.error("contribution write unavailable", error instanceof Error ? error.name : "UnknownError");
    return json({ error: "Submissions are temporarily unavailable. Try again shortly." }, 503, { "retry-after": "30" });
  }
}
