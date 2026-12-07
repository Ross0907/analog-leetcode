import type { Metadata } from "next";
import Link from "next/link";
import { CircuitBoard, FileJson2, FileQuestion, Trophy } from "lucide-react";
import { SiteHeader } from "../components/site-header";
import { SiteFooter } from "../components/site-footer";
import { ProblemExplorer } from "../components/problem-explorer";
import { PracticeTrackNav } from '../components/practice-track-nav';
import { publicPageMetadata } from "../../lib/site-metadata";

export const metadata: Metadata = publicPageMetadata("/problems", "Analog circuit problems",
  "Practice DC, AC, transistor, op-amp, and mixed-signal circuit design with interactive schematics and waveform measurements.");

export default function ProblemsPage() {
  return (
    <>
      <SiteHeader active="problems" wide />
      <main className="page-main">
        <div className="catalog-shell catalog-tracks"><PracticeTrackNav active="analog"/></div>
        <section className="catalog-shell catalog-hero">
          <div>
            <div className="eyebrow"><CircuitBoard size={15} /> Challenge library</div>
            <h1>Analog circuit problems</h1>
            <p>Open a problem to submit a circuit, check a calculated answer, or explore its measurements. The problem label tells you which checks are available.</p>
          </div>
          <div className="catalog-legend">
            <Link className="button button-small button-quiet" href="/leaderboard"><Trophy size={15} aria-hidden="true" /> Solution rankings</Link>
            <Link className="button button-small button-primary" href="/contribute"><FileQuestion size={15} aria-hidden="true" /> Submit a question</Link>
            <Link className="button button-small button-dark" href="/problems/new"><FileJson2 size={15} /> Author a template</Link>
          </div>
        </section>
        <section className="catalog-shell catalog-section">
          <ProblemExplorer />
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
