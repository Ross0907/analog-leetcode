import { notFound, redirect } from 'next/navigation';
import Link from 'next/link';
import { HDL_CHALLENGES } from '@/lib/hdl-challenges';
import { publicPageMetadata } from '@/lib/site-metadata';
import { SiteHeader } from '../../components/site-header';
import { HdlWorkspace } from '../../components/hdl-workspace';
import styles from './workspace-page.module.css';

export async function generateMetadata({params}:{params:Promise<{slug:string}>}) {
  const {slug}=await params;
  const challenge = HDL_CHALLENGES.find(c => c.slug === slug);
  return challenge
    ? publicPageMetadata(`/hdl/${challenge.slug}`, challenge.title, challenge.description)
    : { title: 'HDL problem unavailable', robots: { index: false, follow: false } };
}
export default async function HdlProblemPage({params}:{params:Promise<{slug:string}>}) {
  const {slug}=await params;
  if (slug === 'playground') redirect('/hdl/lab');
  const challenge=HDL_CHALLENGES.find(c=>c.slug===slug);
  if(!challenge)notFound();
  const {solution: _solution,...clientChallenge}=challenge;
  void _solution;
  const index=HDL_CHALLENGES.findIndex(item=>item.slug===slug), previous=HDL_CHALLENGES[index-1], next=HDL_CHALLENGES[index+1];
  return <div className={styles.shell}><SiteHeader active="hdl" compact/><main className={styles.workbench}><div className={styles.breadcrumb}><span><Link href="/hdl">HDL</Link><span aria-hidden="true"> / </span>{challenge.title}</span><nav aria-label="HDL problem navigation">{previous&&<Link href={`/hdl/${previous.slug}`}>← Previous</Link>}<Link href="/hdl">Problem list</Link>{next&&<Link href={`/hdl/${next.slug}`}>Next →</Link>}<Link href="/hdl/lab">HDL Lab</Link><Link href={`/contribute?kind=solution&track=hdl&problem=${slug}`}>Submit a solution</Link></nav></div><HdlWorkspace key={slug} challenge={clientChallenge}/></main></div>;
}
