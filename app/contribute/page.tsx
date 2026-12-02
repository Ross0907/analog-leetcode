import type { Metadata } from 'next';
import { liveChallenges } from '../../lib/challenges';
import { HDL_CHALLENGES } from '../../lib/hdl-challenges';
import { SiteFooter } from '../components/site-footer';
import { SiteHeader } from '../components/site-header';
import { ContributionForm } from './contribution-form';
import styles from './contribute.module.css';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Submit a question or solution',
  description: 'Propose an analog or HDL practice problem, or share a worked solution with AnaCode.',
};

const problems = {
  analog: liveChallenges.map(({ slug, title }) => ({ slug, title })),
  hdl: HDL_CHALLENGES.map(({ slug, title }) => ({ slug, title })),
};

export default async function ContributePage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const track = query.track === 'hdl' ? 'hdl' : 'analog';
  const kind = query.kind === 'solution' ? 'solution' : 'question';
  const problem = problems[track].find(({ slug }) => slug === query.problem)?.slug ?? '';
  const useCircuitDraft = query.circuit === 'draft' && query.track === 'analog' && query.kind === kind
    && (kind === 'solution' ? Boolean(problem) : query.problem === undefined);
  return <>
    <SiteHeader />
    <main className={`shell ${styles.page}`}>
      <header className={styles.intro}>
        <h1>Submit a question or solution</h1>
        <p>Propose a practice problem or share a worked solution with AnaCode.</p>
      </header>
      <ContributionForm key={`${kind}:${track}:${problem}:${useCircuitDraft}`} problems={problems} initialKind={kind} initialTrack={track} initialProblem={problem} useCircuitDraft={useCircuitDraft} />
    </main>
    <SiteFooter />
  </>;
}
