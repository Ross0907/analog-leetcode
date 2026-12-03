import { getUser } from "../../../auth";
import { solutionRankingMetrics } from "../../../../lib/solution-ranking";
import { readSolutionRanking } from "../../../../lib/solution-ranking.server";

const headers = { "cache-control": "private, no-store", vary: "Cookie", "x-content-type-options": "nosniff" };

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const definitions = solutionRankingMetrics(slug);
  if (!definitions.length) return Response.json({ error: "This problem has no verified solution rankings." }, { headers, status: 404 });
  const metricId = new URL(request.url).searchParams.get("metric");
  const metric = metricId === null ? definitions[0] : definitions.find(definition => definition.id === metricId);
  if (!metric) return Response.json({ error: "This metric is unavailable for the problem." }, { headers, status: 404 });

  try {
    const [user, { getDb }] = await Promise.all([getUser(), import("../../../../db")]);
    return Response.json(await readSolutionRanking(getDb(), slug, metric, user?.userId ?? null), { headers });
  } catch (error) {
    console.error("solution rankings unavailable", error instanceof Error ? error.name : "UnknownError");
    return Response.json({ error: "Rankings are temporarily unavailable." }, { headers, status: 503 });
  }
}
