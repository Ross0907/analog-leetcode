import { gradingBlueprint } from "./grading-blueprints";

export const SOLUTION_RANKING_VERSION = 1;

export type RankingMetricId = "components" | "margin" | "power" | "impedance";
export type RankingValues = Partial<Record<RankingMetricId, number>>;

export type RankingMetric = {
  id: RankingMetricId;
  label: string;
  unit: string;
  direction: "lower" | "higher";
  decimals: number;
  description: string;
};

export type SolutionRankingResponse = {
  metric: RankingMetric;
  total: number;
  entries: { rank: number; alias: string; value: number; isYou: boolean }[];
  histogram: { lower: number; upper: number; count: number }[];
  personalBest: { rank: number; value: number; percentile: number | null; tied: number } | null;
  /** Projected placement alongside the other designers, excluding the viewer's best. */
  comparison?: { rank: number; percentile: number | null; tied: number; others: number };
};

const components: RankingMetric = {
  id: "components",
  label: "Component count",
  unit: "parts",
  direction: "lower",
  decimals: 0,
  description: "Verified design parts excluding test sources and ground symbols. The fixed topology gives each accepted design the same count.",
};

const metrics = {
  "precision-voltage-divider": [
    { id: "power", label: "Worst-case divider power", unit: "mW", direction: "lower", decimals: 6, description: "Maximum combined power in both resistors across the supply and resistor tolerance tests." },
    { id: "margin", label: "Ratio error margin", unit: "pp", direction: "higher", decimals: 6, description: "Percentage points between the worst-case ratio error and the 0.5% error limit." },
    components,
  ],
  "rc-cutoff-1khz": [
    { id: "margin", label: "Cutoff error margin", unit: "pp", direction: "higher", decimals: 6, description: "Percentage points between the worst-case cutoff error and the 2% error limit." },
    { id: "impedance", label: "Minimum input impedance", unit: "kΩ", direction: "higher", decimals: 6, description: "Smallest input impedance magnitude at 1 kHz across the resistor and capacitor tolerance tests." },
    components,
  ],
  "inverting-gain-stage": [
    { id: "margin", label: "Gain error margin", unit: "pp", direction: "higher", decimals: 6, description: "Percentage points between the worst-case gain error and the 1% error limit." },
    { id: "impedance", label: "Minimum input impedance", unit: "kΩ", direction: "higher", decimals: 6, description: "Smallest modeled input resistance across the resistor tolerance tests." },
    components,
  ],
} satisfies Record<NonNullable<ReturnType<typeof gradingBlueprint>>, readonly RankingMetric[]>;

const graderVersions = {
  "precision-voltage-divider": "divider-fixed-topology-v2.0.0",
  "rc-cutoff-1khz": "rc-lowpass-fixed-topology-v2.0.0",
  "inverting-gain-stage": "inverting-gain-fixed-topology-v2.0.0",
} satisfies Record<NonNullable<ReturnType<typeof gradingBlueprint>>, string>;

export function solutionRankingMetrics(slug: string): readonly RankingMetric[] {
  const blueprint = gradingBlueprint(slug);
  return blueprint ? metrics[blueprint] : [];
}

export function solutionRankingGraderVersion(slug: string): string | undefined {
  const blueprint = gradingBlueprint(slug);
  return blueprint && graderVersions[blueprint];
}

export function formatRankingValue(value: number, metric: Pick<RankingMetric, "unit" | "decimals">): string {
  const unit = metric.unit === "parts" && value === 1 ? "part" : metric.unit;
  return `${value.toLocaleString("en-US", { maximumFractionDigits: metric.decimals })} ${unit}`;
}
