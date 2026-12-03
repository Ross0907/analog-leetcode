import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { challenges } from "../../lib/challenges";
import { solutionRankingMetrics } from "../../lib/solution-ranking";
import { SiteHeader } from "../components/site-header";
import { SiteFooter } from "../components/site-footer";
import { SolutionRankings } from "../components/solution-rankings";
import styles from "../components/solution-rankings.module.css";

export const metadata: Metadata = {
  title: "Solution rankings",
  description: "Compare component counts, power, and design margins from accepted AnaCode circuit submissions.",
};

const rankedProblems = challenges.flatMap(({ slug, title }) => {
  const metrics = solutionRankingMetrics(slug);
  return metrics.length ? [{ slug, title, metrics }] : [];
});

export default async function LeaderboardPage({ searchParams }: { searchParams: Promise<{ problem?: string | string[] }> }) {
  const { problem } = await searchParams;
  const selected = rankedProblems.find(({ slug }) => slug === problem) ?? rankedProblems[0];

  return (
    <>
      <SiteHeader />
      <main className="page-main">
        <header className={`shell ${styles.directoryHero}`}>
          <h1>Solution rankings</h1>
          <p>Compare accepted circuits by the engineering measurements verified for each problem.</p>
        </header>
        {selected && (
          <div className={`shell ${styles.directory}`}>
            <nav className={styles.problemList} aria-label="Ranked circuit problems">
              <h2>Ranked problems</h2>
              <ul>
                {rankedProblems.map(({ slug, title }) => (
                  <li key={slug}>
                    <Link href={`/leaderboard?problem=${slug}`} aria-current={slug === selected.slug ? "page" : undefined}>
                      {title}<ChevronRight size={14} aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <SolutionRankings key={selected.slug} slug={selected.slug} metrics={selected.metrics} title={selected.title} detailed />
          </div>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
