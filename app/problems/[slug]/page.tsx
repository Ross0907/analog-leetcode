import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ChevronLeft, ChevronRight, CircuitBoard, FlaskConical, ListChecks, Settings2, Shuffle, Tags } from "lucide-react";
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
  const others = challenges.filter((item) => item.slug !== challenge.slug && item.available);
  const random = others[(challenge.id * 7 + 3) % others.length] ?? challenge;
  const rankingMetrics = solutionRankingMetrics(challenge.slug);

  return (
    <main className="challenge-page">
      <ChallengeSplitWorkspace
        navigation={<>
          <Link href="/" className="challenge-brand" aria-label="AnaCode home">
            <BrandMark compact />
          </Link>
          <div className="challenge-context">
            <Link href="/problems" aria-label="Problems" title="Problem list"><ArrowLeft size={16} aria-hidden="true" /> <span>Problem List</span></Link>
          </div>
          <nav className="challenge-nav-buttons" aria-label="Adjacent challenges">
            {previous && <Link href={`/problems/${previous.slug}`} aria-label={`Previous: ${previous.title}`}><ChevronLeft size={16} aria-hidden="true" /></Link>}
            {next && <Link href={`/problems/${next.slug}`} aria-label={`Next: ${next.title}`}><ChevronRight size={16} aria-hidden="true" /></Link>}
            <Link className="challenge-random" href={`/problems/${random.slug}`} aria-label="Pick another problem" title="Pick another problem"><Shuffle size={15} aria-hidden="true" /></Link>
          </nav>
        </>}
        utilities={<>
          <Link href="/settings" className="challenge-icon-button challenge-settings" aria-label="Settings" title="Settings"><Settings2 size={16} aria-hidden="true" /><span>Settings</span></Link>
          <ThemeToggle />
        </>}
        description={
          <div className="brief-scroll" role="region" aria-label="Problem description">
            <h1>{challenge.id}. {challenge.title}</h1>
            <div className="problem-chips">
              <span className={`difficulty difficulty-${challenge.difficulty.toLowerCase()}`}>{challenge.difficulty}</span>
              <a className="problem-chip" href="#problem-topics"><Tags size={13} aria-hidden="true" /> Topics</a>
              <span className="problem-chip"><CircuitBoard size={13} aria-hidden="true" /> {challenge.domain}</span>
              <span className="problem-chip problem-chip-judge"><ListChecks size={13} aria-hidden="true" /> {assessment.label}</span>
              {challenge.acceptance !== null && challenge.attempts > 0 && <span className="problem-chip">{challenge.acceptance}% acceptance</span>}
            </div>
            <div className="problem-body">
              <p className="problem-summary">{challenge.summary}</p>
              <p>{challenge.objective}</p>
            </div>

            <div className="problem-example">
              <strong>Example 1:</strong>
              <pre><b>Analysis:</b> {challenge.analysis}{"\n"}<b>Probe:</b>    V({challenge.probe}){"\n"}<b>Check:</b>    {assessment.label}</pre>
            </div>

            {challenge.blocks && <ConverterBlockDiagram diagram={challenge.blocks} />}

            <div className="brief-section">
              <h2>Constraints:</h2>
              <ul className="constraint-list">
                {challenge.constraints.map((constraint) => <li key={constraint}><code>{constraint}</code></li>)}
              </ul>
            </div>

            <div className="judge-note">
              <FlaskConical size={18} aria-hidden="true" />
              <div>
                <strong>{assessment.heading}</strong>
                <p>{assessment.instructions}</p>
                {rankingMetrics.length > 0 && <a href="#solution-rankings">View solution rankings</a>}
              </div>
            </div>

            <details className="problem-accordion" id="problem-topics" open>
              <summary><Tags size={14} aria-hidden="true" /> Topics</summary>
              <div className="topic-row large">{challenge.topics.map((topic) => <em key={topic}>{topic}</em>)}</div>
            </details>
          </div>
        }
        solutions={
          <div className="solutions-scroll" role="region" aria-label="Solutions">
            {rankingMetrics.length > 0
              ? <SolutionRankings key={challenge.slug} slug={challenge.slug} metrics={rankingMetrics} />
              : <p className="solutions-empty">This problem has no public ranking metric yet. Share a written solution to help other designers.</p>}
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
