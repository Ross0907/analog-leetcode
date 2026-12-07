import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, ChevronLeft, ChevronRight, FlaskConical, ListChecks, Settings2 } from "lucide-react";
import { challenges, getChallenge } from "../../../lib/challenges";
import { challengeAssessment } from "../../../lib/challenge-assessment";
import { solutionRankingMetrics } from "../../../lib/solution-ranking";
import { publicPageMetadata } from "../../../lib/site-metadata";
import { BrandMark } from "../../components/brand-mark";
import { ChallengeWorkbench } from "../../components/challenge-workbench";
import { ChallengeSplitWorkspace } from "../../components/challenge-split-workspace";
import { ThemeToggle } from "../../components/theme-toggle";
import { ConverterBlockDiagram } from "../../components/converter-block-diagram";
import { SolutionRankings } from "../../components/solution-rankings";

export function generateStaticParams() {
  return challenges.map((challenge) => ({ slug: challenge.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const challenge = getChallenge(slug);
  return challenge?.available
    ? publicPageMetadata(`/problems/${challenge.slug}`, challenge.title, challenge.summary)
    : { title: challenge?.title ?? "Problem not found", robots: { index: false, follow: false } };
}

export default async function ChallengePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const challenge = getChallenge(slug);
  if (!challenge) notFound();
  const previous = challenges.find((item) => item.id === challenge.id - 1);
  const next = challenges.find((item) => item.id === challenge.id + 1);
  const assessment = challengeAssessment(challenge);
  const rankingMetrics = solutionRankingMetrics(challenge.slug);

  return (
    <main className="challenge-page">
      <ChallengeSplitWorkspace
        navigation={<>
          <Link href="/" className="challenge-brand" aria-label="AnaCode home">
            <BrandMark compact />
          </Link>
          <div className="challenge-context">
            <Link href="/problems" aria-label="Problems" title="Problems"><ArrowLeft size={16} aria-hidden="true" /> <span>Problems</span></Link>
          </div>
          <nav className="challenge-nav-buttons" aria-label="Adjacent challenges">
            {previous && <Link href={`/problems/${previous.slug}`} aria-label={`Previous: ${previous.title}`}><ChevronLeft size={16} aria-hidden="true" /></Link>}
            {next && <Link href={`/problems/${next.slug}`} aria-label={`Next: ${next.title}`}><ChevronRight size={16} aria-hidden="true" /></Link>}
          </nav>
        </>}
        utilities={<>
          <Link href="/settings" className="challenge-icon-button challenge-settings" aria-label="Settings" title="Settings"><Settings2 size={16} aria-hidden="true" /><span>Settings</span></Link>
          <ThemeToggle />
        </>}
        description={
          <div className="brief-scroll" role="region" aria-label="Problem description">
            <div className="problem-kicker">PROBLEM {String(challenge.id).padStart(2, "0")} · {challenge.domain.toUpperCase()}</div>
            <h1>{challenge.title}</h1>
            <div className="challenge-quickstats">
              <span className={`difficulty difficulty-${challenge.difficulty.toLowerCase()}`}>{challenge.difficulty}</span>
              {challenge.acceptance !== null && challenge.attempts > 0 && <span>{challenge.acceptance}% acceptance</span>}
            </div>
            <p className="problem-summary">{challenge.summary}</p>
            <div className="judge-note">
              <ListChecks size={18} aria-hidden="true" />
              <div>
                <strong>{assessment.heading}</strong>
                <p>{assessment.instructions}</p>
                {rankingMetrics.length > 0 && <a href="#solution-rankings">View solution rankings</a>}
              </div>
            </div>

            <div className="brief-section">
              <h2>Design objective</h2>
              <p>{challenge.objective}</p>
            </div>

            <div className="brief-section">
              <h2>Constraints</h2>
              <ul className="constraint-list">
                {challenge.constraints.map((constraint) => <li key={constraint}><CheckCircle2 size={16} /> {constraint}</li>)}
              </ul>
            </div>

            <div className="analysis-card">
              <div className="analysis-icon"><FlaskConical size={19} /></div>
              <div><span>Required analysis</span><strong>{challenge.analysis}</strong></div>
              <small>Probe: V({challenge.probe})</small>
            </div>

            {challenge.blocks && <ConverterBlockDiagram diagram={challenge.blocks} />}

            <div className="brief-section">
              <h2>Concepts</h2>
              <div className="topic-row large">{challenge.topics.map((topic) => <em key={topic}>{topic}</em>)}</div>
            </div>

            {rankingMetrics.length > 0 && <SolutionRankings key={challenge.slug} slug={challenge.slug} metrics={rankingMetrics} />}
            <div className="brief-section">
              <Link className="button button-small button-quiet" href={`/contribute?kind=solution&track=analog&problem=${challenge.slug}`}>Share a written solution</Link>
            </div>
          </div>
        }
        workbench={<section className="simulator-pane schematic-challenge-pane">
          <ChallengeWorkbench starterNetlist={challenge.starterNetlist} probe={challenge.probe} challengeSlug={challenge.slug} judge={challenge.judge} />
        </section>}
      />
    </main>
  );
}
