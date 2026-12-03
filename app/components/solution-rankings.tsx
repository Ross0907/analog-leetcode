"use client";

import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUp, BarChart3, Trophy } from "lucide-react";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import {
  formatRankingValue,
  type RankingMetric,
  type RankingMetricId,
  type SolutionRankingResponse,
} from "../../lib/solution-ranking";
import styles from "./solution-rankings.module.css";

type RankingView = { metric: RankingMetricId; revision: number } &
  ({ kind: "ready"; data: SolutionRankingResponse } | { kind: "error" });

export function SolutionRankings({ slug, metrics, title = "Solution rankings", detailed = false }: {
  slug: string;
  metrics: readonly RankingMetric[];
  title?: string;
  detailed?: boolean;
}) {
  const id = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const [selected, setSelected] = useState(metrics[0]?.id);
  const [visible, setVisible] = useState(detailed);
  const [revision, setRevision] = useState(0);
  const [view, setView] = useState<RankingView | null>(null);
  const metric = metrics.find((item) => item.id === selected) ?? metrics[0];

  useEffect(() => {
    if (visible) return;
    const section = sectionRef.current;
    if (!section) return;
    if (typeof IntersectionObserver === "undefined") {
      const timer = window.setTimeout(() => setVisible(true), 0);
      return () => window.clearTimeout(timer);
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "100px 0px" });
    observer.observe(section);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    function refresh(event: Event) {
      if ((event as CustomEvent<string>).detail === slug) setRevision((value) => value + 1);
    }
    window.addEventListener("anacode-rankings-changed", refresh);
    return () => window.removeEventListener("anacode-rankings-changed", refresh);
  }, [slug]);

  const metricId = metric?.id;
  useEffect(() => {
    if (!visible || !metricId) return;
    const request = new AbortController();
    const key = { metric: metricId, revision };
    void fetch(`/api/solution-rankings/${encodeURIComponent(slug)}?metric=${encodeURIComponent(metricId)}`, {
      cache: "no-store",
      signal: request.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error("Unable to load rankings.");
      const data = await response.json() as SolutionRankingResponse;
      if (!request.signal.aborted) setView({ ...key, kind: "ready", data });
    }).catch(() => {
      if (!request.signal.aborted) setView({ ...key, kind: "error" });
    });
    return () => request.abort();
  }, [metricId, revision, slug, visible]);

  if (!metric) return null;
  const current = view?.metric === metric.id && view.revision === revision ? view : null;
  const data = current?.kind === "ready" ? current.data : null;
  const Direction = metric.direction === "higher" ? ArrowUp : ArrowDown;

  return (
    <section id="solution-rankings" ref={sectionRef} aria-labelledby={`${id}-title`} className={`${styles.board}${detailed ? ` ${styles.detailed}` : ""}`}>
      <header className={styles.boardHeader}>
        <div className={styles.boardTitle}>
          <Trophy size={16} aria-hidden="true" />
          <h2 id={`${id}-title`}>{title}</h2>
        </div>
        <Link className={styles.boardLink} href={detailed ? `/problems/${slug}` : `/leaderboard?problem=${slug}`}>
          {detailed ? "Open problem" : "Full rankings"} <ArrowRight size={13} aria-hidden="true" />
        </Link>
      </header>

      <div className={styles.metricPanel}>
        <div className={styles.metricControl}>
          <label htmlFor={`${id}-metric`}>Compare by</label>
          <select id={`${id}-metric`} value={metric.id} onChange={(event) => setSelected(event.target.value as RankingMetricId)}>
            {metrics.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </div>
        <div className={styles.metricDescription}>
          <span><Direction size={13} aria-hidden="true" /> {metric.direction === "higher" ? "Higher" : "Lower"} is better</span>
          <p>{metric.description}</p>
        </div>
      </div>

      {!current && <p className={styles.message} role="status">Loading rankings…</p>}
      {current?.kind === "error" && (
        <div className={styles.message}>
          <p role="status">Rankings are temporarily unavailable.</p>
          <button className={styles.retry} type="button" onClick={() => setRevision((value) => value + 1)}>Retry</button>
        </div>
      )}
      {data && (data.total === 0 ? (
        <div className={styles.empty}>
          <BarChart3 size={23} aria-hidden="true" />
          <p><strong>No ranked solutions yet</strong></p>
          <p>Sign in and submit a passing circuit to set the first benchmark.</p>
        </div>
      ) : (
        <>
          {data.personalBest && (
            <div className={styles.personal}>
              <div>
                <span>Your best</span>
                <strong>{formatRankingValue(data.personalBest.value, metric)}</strong>
              </div>
              <div className={styles.personalRank}>
                <strong>#{data.personalBest.rank}</strong>
                <span>of {data.total.toLocaleString("en-US")}{data.personalBest.tied > 1 ? ` · ${data.personalBest.tied} tied` : ""}</span>
              </div>
              {data.personalBest.percentile !== null && (
                <p>Better than {data.personalBest.percentile.toLocaleString("en-US", { maximumFractionDigits: 1 })}% of other designers</p>
              )}
            </div>
          )}
          <Distribution key={metric.id} data={data} metric={metric} />
          <div className={styles.tableWrap}>
            <table>
              <caption className="sr-only">Top solutions by {metric.label}</caption>
              <thead><tr><th scope="col">Rank</th><th scope="col">Designer</th><th scope="col">Result</th></tr></thead>
              <tbody>
                {data.entries.map((entry) => (
                  <tr key={entry.alias} className={entry.isYou ? styles.yourRow : undefined}>
                    <td>#{entry.rank}</td>
                    <td>{entry.isYou ? "You" : entry.alias}</td>
                    <td>{formatRankingValue(entry.value, metric)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={styles.footnote}>
            {data.entries.length < data.total ? `Showing the top ${data.entries.length}. ` : ""}
            Each designer contributes one best verified result to this metric.
          </p>
        </>
      ))}
    </section>
  );
}

function Distribution({ data, metric }: { data: SolutionRankingResponse; metric: RankingMetric }) {
  const [selectedBin, setSelectedBin] = useState<number | null>(null);
  const histogram = data.histogram;
  const first = histogram[0];
  const last = histogram.at(-1);
  const largest = Math.max(1, ...histogram.map(({ count }) => count));
  const bestValue = data.personalBest?.value;
  const bestIndex = bestValue === undefined || !first || !last ? -1 : histogram.length === 1 ? 0
    : Math.min(histogram.length - 1, Math.floor((bestValue - first.lower) / (last.upper - first.lower) * histogram.length));
  const activeBin = selectedBin === null ? histogram[bestIndex] : histogram[selectedBin];
  const describeBin = ({ lower, upper, count }: typeof histogram[number]) => {
    const range = lower === upper ? formatRankingValue(lower, metric)
      : `${formatRankingValue(lower, metric)}–${formatRankingValue(upper, metric)}`;
    return `${range} · ${count.toLocaleString("en-US")} ${count === 1 ? "designer" : "designers"}`;
  };

  if (!first || !last) return null;
  return (
    <figure className={styles.distribution}>
      <figcaption>
        <strong>Distribution</strong>
        <span>{data.total.toLocaleString("en-US")} {data.total === 1 ? "designer" : "designers"}</span>
      </figcaption>
      <div role="group" aria-label="Distribution buckets" className={styles.histogram} data-single={histogram.length === 1 || undefined}>
        {histogram.map((bin, index) => (
          <button
            type="button"
            key={`${bin.lower}:${bin.upper}`}
            aria-label={describeBin(bin)}
            aria-pressed={selectedBin === index}
            title={describeBin(bin)}
            data-personal={bestIndex === index || undefined}
            onClick={() => setSelectedBin(index)}
            style={{ "--bar-height": `${bin.count / largest * 100}%` } as CSSProperties}
          >
            <span />
          </button>
        ))}
      </div>
      <div className={styles.axis} aria-hidden="true">
        <span>{formatRankingValue(first.lower, metric)}</span>
        {last.upper !== first.lower && <span>{formatRankingValue(last.upper, metric)}</span>}
      </div>
      {activeBin && <p className={styles.binReadout} aria-live="polite">{describeBin(activeBin)}</p>}
    </figure>
  );
}
