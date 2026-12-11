import type { Metadata } from "next";
import Link from "next/link";
import { CircuitBoard, FileQuestion, Trophy } from "lucide-react";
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
        <section className="catalog-shell catalog-hero catalog-hero-compact">
          <div>
            <h1><CircuitBoard size={22} aria-hidden="true" /> Analog circuit problems</h1>
            <p>Build the circuit, probe it, then submit. Each problem’s label tells you which checks it runs.</p>
          </div>
          <div className="catalog-legend">
            <Link className="button button-small button-quiet" href="/leaderboard"><Trophy size={15} aria-hidden="true" /> Solution rankings</Link>
            <Link className="button button-small button-primary" href="/contribute"><FileQuestion size={15} aria-hidden="true" /> Submit a question</Link>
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
