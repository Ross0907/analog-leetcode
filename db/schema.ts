import { sql } from "drizzle-orm";
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  displayName: text("display_name").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  lastSeenAt: text("last_seen_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const submissions = sqliteTable("submissions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  problemSlug: text("problem_slug").notNull(),
  problemVersion: integer("problem_version").notNull(),
  status: text("status", { enum: ["accepted", "rejected"] }).notNull(),
  solutionJson: text("solution_json").notNull(),
  resultJson: text("result_json").notNull().default("{}"),
  score: integer("score").notNull(),
  runtimeMs: integer("runtime_ms").notNull(),
  graderVersion: text("grader_version").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("idx_submissions_user_idempotency").on(table.userId, table.idempotencyKey),
  index("idx_submissions_user_created").on(table.userId, table.createdAt),
  index("idx_submissions_problem_score").on(table.problemSlug, table.score),
]);

export const userProblemProgress = sqliteTable("user_problem_progress", {
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  problemSlug: text("problem_slug").notNull(),
  bestScore: integer("best_score").notNull().default(0),
  attemptCount: integer("attempt_count").notNull().default(0),
  solvedAt: text("solved_at"),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  primaryKey({ columns: [table.userId, table.problemSlug] }),
  index("idx_progress_problem_score").on(table.problemSlug, table.bestScore),
]);

export const rankedSolutionBests = sqliteTable("ranked_solution_bests", {
  problemSlug: text("problem_slug").notNull(),
  problemVersion: integer("problem_version").notNull(),
  rankingVersion: integer("ranking_version").notNull(),
  graderVersion: text("grader_version").notNull(),
  metricId: text("metric_id").notNull(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  submissionId: text("submission_id").notNull().references(() => submissions.id, { onDelete: "cascade" }),
  value: real("value").notNull(),
  sortValue: real("sort_value").notNull(),
}, (table) => [
  primaryKey({ columns: [table.problemSlug, table.problemVersion, table.rankingVersion, table.graderVersion, table.metricId, table.userId] }),
  index("idx_ranked_solution_order").on(table.problemSlug, table.problemVersion, table.rankingVersion, table.graderVersion, table.metricId, table.sortValue, table.userId),
]);

/**
 * A small, shared fixed-window throttle for write APIs. The subject is a
 * one-way digest of the edge-provided client address; raw addresses are never
 * persisted. Expiry is explicit so old buckets can be pruned opportunistically.
 */
export const apiRateLimits = sqliteTable("api_rate_limits", {
  subjectHash: text("subject_hash").primaryKey(),
  windowStartedAtMs: integer("window_started_at_ms").notNull(),
  requestCount: integer("request_count").notNull(),
  expiresAtMs: integer("expires_at_ms").notNull(),
}, (table) => [
  index("idx_api_rate_limits_expiry").on(table.expiresAtMs),
]);

export const contributions = sqliteTable("contributions", {
  id: text("id").primaryKey(),
  submissionId: text("submission_id"),
  kind: text("kind", { enum: ["question", "solution"] }).notNull(),
  track: text("track", { enum: ["analog", "hdl"] }).notNull(),
  title: text("title").notNull(),
  problemSlug: text("problem_slug"),
  body: text("body").notNull(),
  source: text("source"),
  userId: text("user_id"),
  status: text("status", { enum: ["pending", "accepted", "rejected"] }).notNull().default("pending"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("idx_contributions_submission_id").on(table.submissionId),
  index("idx_contributions_status_created").on(table.status, table.createdAt),
]);
