import { sql } from "drizzle-orm";
import { rankedSolutionBests } from "../db/schema";
import type { GradeResult } from "./grader.server";
import {
  SOLUTION_RANKING_VERSION,
  solutionRankingGraderVersion,
  solutionRankingMetrics,
  type RankingMetric,
  type SolutionRankingResponse,
} from "./solution-ranking";

type Database = ReturnType<typeof import("../db")["getDb"]>;
const LEADER_LIMIT = 20;
const MAX_BUCKETS = 10;

export function rankAcceptedSolution(db: Database, input: {
  slug: string;
  problemVersion: number;
  userId: string;
  submissionId: string;
  grade: GradeResult;
}) {
  const { slug, problemVersion, userId, submissionId, grade } = input;
  if (!grade.passed || !grade.ranking || grade.graderVersion !== solutionRankingGraderVersion(slug)) return;
  const rows = solutionRankingMetrics(slug).flatMap(metric => {
    const value = grade.ranking?.[metric.id];
    if (typeof value !== "number" || !Number.isFinite(value)) return [];
    return [{
      problemSlug: slug,
      problemVersion,
      rankingVersion: SOLUTION_RANKING_VERSION,
      graderVersion: grade.graderVersion,
      metricId: metric.id,
      userId,
      submissionId,
      value,
      sortValue: metric.direction === "lower" ? value : -value,
    }];
  });
  if (!rows.length) return;
  const table = rankedSolutionBests;
  return db.insert(table).values(rows).onConflictDoUpdate({
    target: [table.problemSlug, table.problemVersion, table.rankingVersion, table.graderVersion, table.metricId, table.userId],
    set: {
      submissionId: sql`excluded.submission_id`,
      value: sql`excluded.value`,
      sortValue: sql`excluded.sort_value`,
    },
    setWhere: sql`excluded.sort_value < ${table.sortValue}`,
  });
}

type BoardRow = {
  total: number;
  low: number | null;
  high: number | null;
  bucket_count: number;
  mine: number | null;
  better: number;
  tied: number;
  comparison_better?: number;
  comparison_tied?: number;
  leaders: string;
  buckets: string;
};

export async function readSolutionRanking(db: Database, slug: string, metric: RankingMetric, userId: string | null, value?: number): Promise<SolutionRankingResponse> {
  const graderVersion = solutionRankingGraderVersion(slug);
  if (!graderVersion) throw new Error("Ranked grader version is missing.");

  const roundedValue = value === undefined ? null : Number(value.toFixed(metric.decimals));
  const comparisonOrder = roundedValue === null ? null : metric.direction === "lower" ? roundedValue : -roundedValue;
  const comparisonColumns = comparisonOrder === null ? sql`` : sql`,
      (SELECT COUNT(*) FROM population WHERE user_id IS NOT ${userId} AND sort_value < ${comparisonOrder}) AS comparison_better,
      (SELECT COUNT(*) FROM population WHERE user_id IS NOT ${userId} AND sort_value = ${comparisonOrder}) AS comparison_tied`;

  // Use one snapshot so a concurrently updated best cannot skew the chart,
  // leaderboard or personal placement. Only bounded rows leave the database.
  const [board] = await db.all<BoardRow>(sql`
    WITH population AS NOT MATERIALIZED (
      SELECT user_id, value, sort_value FROM ${rankedSolutionBests}
      WHERE problem_slug = ${slug} AND problem_version = 1 AND ranking_version = ${SOLUTION_RANKING_VERSION}
        AND grader_version = ${graderVersion} AND metric_id = ${metric.id}
    ), summary AS (
      SELECT COUNT(*) AS total, MIN(value) AS low, MAX(value) AS high,
        MAX(CASE WHEN user_id = ${userId} THEN value END) AS mine,
        MAX(CASE WHEN user_id = ${userId} THEN sort_value END) AS my_order
      FROM population
    ), stats AS (
      SELECT *, CASE WHEN low = high OR total = 0 THEN 1
        ELSE MAX(2, MIN(${MAX_BUCKETS}, CAST(ROUND((high - low) * ${10 ** metric.decimals}) AS INTEGER) + 1))
        END AS bucket_count
      FROM summary
    ), histogram AS (
      SELECT CASE WHEN stats.bucket_count = 1 THEN 0 ELSE MIN(stats.bucket_count - 1,
        CAST((population.value - stats.low) / (stats.high - stats.low) * stats.bucket_count AS INTEGER)) END AS bucket,
        COUNT(*) AS frequency
      FROM population CROSS JOIN stats GROUP BY bucket
    ), top_solutions AS (
      SELECT user_id, value FROM population ORDER BY sort_value, user_id LIMIT ${LEADER_LIMIT}
    )
    SELECT total, low, high, bucket_count, mine,
      (SELECT COUNT(*) FROM population WHERE sort_value < stats.my_order) AS better,
      (SELECT COUNT(*) FROM population WHERE sort_value = stats.my_order) AS tied${comparisonColumns},
      (SELECT json_group_array(json_object('userId', user_id, 'value', value)) FROM top_solutions) AS leaders,
      (SELECT json_group_array(json_object('bucket', bucket, 'count', frequency)) FROM histogram) AS buckets
    FROM stats
  `);
  if (!board) throw new Error("Rankings query returned no summary.");
  const leaders = JSON.parse(board.leaders) as { userId: string; value: number }[];
  let rank = 0;
  const entries = await Promise.all(leaders.map(async (entry, index) => {
    if (index === 0 || leaders[index - 1].value !== entry.value) rank = index + 1;
    const tiedRank = rank;
    return {
      rank: tiedRank,
      alias: await solutionAlias(slug, entry.userId),
      value: entry.value,
      isYou: entry.userId === userId,
    };
  }));

  const { total, low, high, bucket_count: bucketCount, mine, better, tied } = board;
  const counts = new Map((JSON.parse(board.buckets) as { bucket: number; count: number }[]).map(({ bucket, count }) => [bucket, count]));
  const histogram = low === null || high === null ? [] : Array.from({ length: bucketCount }, (_, index) => ({
    lower: low + (high - low) * index / bucketCount,
    upper: index + 1 === bucketCount ? high : low + (high - low) * (index + 1) / bucketCount,
    count: counts.get(index) ?? 0,
  }));
  const others = total - Number(mine !== null);
  const comparisonBetter = board.comparison_better ?? 0;
  const comparisonTied = board.comparison_tied ?? 0;
  return {
    metric, total, entries, histogram,
    personalBest: mine === null ? null : {
      rank: better + 1,
      value: mine,
      percentile: total < 2 ? null : 100 * (total - better - tied) / (total - 1),
      tied,
    },
    ...(comparisonOrder !== null && {
      comparison: {
        rank: comparisonBetter + 1,
        percentile: others ? 100 * (others - comparisonBetter - comparisonTied) / others : null,
        tied: comparisonTied,
        others,
      },
    }),
  };
}

async function solutionAlias(slug: string, userId: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`anacode-board-v1:${slug}:${userId}`));
  const suffix = Array.from(new Uint8Array(digest, 0, 5), byte => byte.toString(16).padStart(2, "0")).join("");
  return `Builder ${suffix}`;
}
