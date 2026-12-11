"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ChevronDown, ChevronUp, Filter, Search, Shuffle, SlidersHorizontal } from "lucide-react";
import { challenges, type Difficulty, type Domain } from "../../lib/challenges";
import { challengeAssessment } from "../../lib/challenge-assessment";
import { readPracticeProgress } from "../../lib/practice-progress";

const difficulties: Array<Difficulty | "All"> = ["All", "Foundation", "Intermediate", "Advanced", "Expert"];
const domains: Array<Domain | "All"> = ["All", "DC", "AC", "Semiconductors", "Op-amps", "Digital"];
const subscribeHydration = () => () => {};
const topicCounts = [...challenges.reduce((counts, challenge) => {
  for (const topic of challenge.topics) counts.set(topic, (counts.get(topic) ?? 0) + 1);
  return counts;
}, new Map<string, number>())].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]));

export function ProblemExplorer() {
  const router = useRouter();
  const hydrated = useSyncExternalStore(subscribeHydration, () => true, () => false);
  const [query, setQuery] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty | "All">("All");
  const [domain, setDomain] = useState<Domain | "All">("All");
  const [status, setStatus] = useState<"All" | "Solved" | "Unsolved">("All");
  const [solved, setSolved] = useState<string[]>([]);
  const [topic, setTopic] = useState<string | null>(null);
  const [topicsExpanded, setTopicsExpanded] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let serverSolved: string[] = [];
    const update = () => setSolved([...new Set([...serverSolved, ...readPracticeProgress()])]);
    const timer = window.setTimeout(update, 0);
    window.addEventListener("storage", update);
    window.addEventListener("anacode-progress", update);
    fetch("/api/progress", { signal: controller.signal }).then(async (response) => {
      if (!response.ok) return;
      const data = await response.json() as { solvedSlugs?: unknown };
      if (Array.isArray(data.solvedSlugs)) serverSolved = data.solvedSlugs.filter((slug): slug is string => typeof slug === "string");
      update();
    }).catch(() => { /* Local practice progress remains available offline. */ });
    return () => { controller.abort(); clearTimeout(timer); window.removeEventListener("storage", update); window.removeEventListener("anacode-progress", update); };
  }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return challenges.filter((challenge) => {
      const matchesSearch = !needle || `${challenge.title} ${challenge.summary} ${challenge.topics.join(" ")}`.toLowerCase().includes(needle);
      return matchesSearch && (!topic || challenge.topics.includes(topic)) && (difficulty === "All" || challenge.difficulty === difficulty) && (domain === "All" || challenge.domain === domain) && (status === "All" || (status === "Solved" ? solved.includes(challenge.slug) : !solved.includes(challenge.slug)));
    });
  }, [query, topic, difficulty, domain, status, solved]);

  return (
    <div className="catalog-layout" aria-busy={!hydrated}>
      <div className="catalog-topics" data-expanded={topicsExpanded || undefined}>
        <div className="catalog-topic-list" role="group" aria-label="Topics">
          {topicCounts.map(([name, count]) => (
            <button key={name} type="button" disabled={!hydrated} aria-pressed={topic === name} onClick={() => setTopic(topic === name ? null : name)}>
              {name}<span>{count}</span>
            </button>
          ))}
        </div>
        <button type="button" className="catalog-topic-toggle" onClick={() => setTopicsExpanded(!topicsExpanded)} aria-expanded={topicsExpanded}>
          {topicsExpanded ? <>Collapse <ChevronUp size={14} aria-hidden="true" /></> : <>Expand <ChevronDown size={14} aria-hidden="true" /></>}
        </button>
      </div>
      <div className="catalog-toolbar">
        <label className="search-box">
          <Search size={18} />
          <span className="sr-only">Search problems</span>
          <input value={query} disabled={!hydrated} onChange={(event) => setQuery(event.target.value)} placeholder="Search titles, topics, or skills…" />
        </label>
        <span className="result-count"><SlidersHorizontal size={16} /> {filtered.length} problems</span>
        <span className="solved-count" aria-hidden="true"><span className="solved-ring" />{challenges.filter((challenge) => solved.includes(challenge.slug)).length}/{challenges.length} Solved</span>
        <button type="button" className="button button-small button-quiet catalog-random" title="Random problem" disabled={!hydrated || !filtered.length} onClick={() => {
          const chosen = filtered[Math.floor(Math.random() * filtered.length)];
          if (chosen) router.push(`/problems/${chosen.slug}`);
        }}><Shuffle size={15} aria-hidden="true" /> Random problem</button>
      </div>
      <aside className="filter-panel" aria-label="Problem filters">
        <div className="filter-heading"><Filter size={17} /> Filters</div>
        <fieldset disabled={!hydrated}>
          <legend>Difficulty</legend>
          {difficulties.map((item) => (
            <label key={item}>
              <input type="radio" name="difficulty" checked={difficulty === item} onChange={() => setDifficulty(item)} />
              <span>{item}</span>
              <small>{item === "All" ? challenges.length : challenges.filter((problem) => problem.difficulty === item).length}</small>
            </label>
          ))}
        </fieldset>
        <fieldset disabled={!hydrated}>
          <legend>Domain</legend>
          {domains.map((item) => (
            <label key={item}>
              <input type="radio" name="domain" checked={domain === item} onChange={() => setDomain(item)} />
              <span>{item}</span>
            </label>
          ))}
        </fieldset>
        <fieldset disabled={!hydrated}><legend>Progress</legend>{(["All", "Solved", "Unsolved"] as const).map((item) => <label key={item}><input type="radio" name="progress" checked={status === item} onChange={() => setStatus(item)} /><span>{item}</span></label>)}</fieldset>
        <p className="result-count">{challenges.filter((challenge) => solved.includes(challenge.slug)).length} / {challenges.length} completed</p>
        <button className="clear-filters" type="button" disabled={!hydrated} onClick={() => { setDifficulty("All"); setDomain("All"); setStatus("All"); setQuery(""); setTopic(null); }}>Clear filters</button>
      </aside>

      <div className="catalog-main">
        <div className="catalog-table" role="table" aria-label="Analog electronics problems">
          <div className="catalog-header" role="row">
            <span>Status</span><span>Title</span><span>Difficulty</span><span>Domain</span><span>Acceptance</span><span />
          </div>
          {filtered.map((challenge) => (
            <Link className="catalog-row" href={`/problems/${challenge.slug}`} key={challenge.slug} role="row">
              <span className="catalog-status" aria-label={solved.includes(challenge.slug) ? "Solved" : "Unsolved"}>
                {solved.includes(challenge.slug) ? <CheckCircle2 size={17} /> : <span className="ranked-dot" />}
              </span>
              <span className="catalog-problem" title={challenge.summary}>
                <strong>{challenge.id}. {challenge.title}</strong>
                <span className="topic-row"><em>{challengeAssessment(challenge).label}</em></span>
              </span>
              <span><i className={`difficulty difficulty-${challenge.difficulty.toLowerCase()}`}>{challenge.difficulty}</i></span>
              <span className="domain-cell">{challenge.domain}</span>
              <span className="acceptance-cell">
                {challenge.acceptance !== null && challenge.attempts > 0
                  ? <b>{challenge.acceptance}%</b>
                  : <small>New</small>}
              </span>
              <span />
            </Link>
          ))}
        </div>

        {filtered.length === 0 && (
          <div className="empty-state"><Search size={26} /><h3>No matching problems</h3><p>Try a broader search or clear one of the filters.</p></div>
        )}
      </div>
    </div>
  );
}
