import Link from "next/link";
import { BookOpen, Braces, ChevronDown, CircuitBoard, FlaskConical, Gauge, Menu, Settings } from "lucide-react";
import { BrandMark } from "./brand-mark";
import { ThemeToggle } from "./theme-toggle";
import { getUser } from "../auth";

export async function SiteHeader({ active, compact = false, wide = false }: { active?: "problems" | "learn" | "lab" | "hdl" | "hdl-lab"; compact?: boolean; wide?: boolean }) {
  const user = await getUser();
  return (
    <header className={`site-header${compact ? ' site-header-compact' : ''}`}>
      <div className={`header-inner${wide ? ' catalog-shell' : ''}`}>
        <Link href="/" className="brand-link" aria-label="AnaCode home">
          <BrandMark />
        </Link>
        <nav className="desktop-nav" aria-label="Primary navigation">
          <Link className={active === "problems" ? "nav-link active" : "nav-link"} href="/problems">Problems</Link>
          <Link className={active === "learn" ? "nav-link active" : "nav-link"} href="/learn">Learn</Link>
          <Link className={active === "lab" ? "nav-link active" : "nav-link"} href="/lab">Circuit Lab</Link>
          <Link className={active === "hdl" ? "nav-link active" : "nav-link"} href="/hdl">HDL Practice</Link>
          <Link className={active === "hdl-lab" ? "nav-link active" : "nav-link"} href="/hdl/lab" aria-current={active === "hdl-lab" ? "page" : undefined}>HDL Lab</Link>
        </nav>
        <div className="header-actions">
          <Link className="text-button" href="/settings" aria-label="Settings"><Settings size={18}/></Link>
          <ThemeToggle />
          <Link className="text-button desktop-only" href={user ? "/profile" : "/login"}>{user ? "Your profile" : "Sign in"}</Link>
          {!compact && <Link className="button button-small button-dark desktop-only" href="/problems/precision-voltage-divider">Start solving</Link>}
          <details className="mobile-menu">
            <summary aria-label="Open navigation"><Menu size={20} /></summary>
            <nav aria-label="Mobile navigation">
              <Link href="/problems"><Gauge size={17} /> Problems</Link>
              <Link href="/learn"><BookOpen size={17} /> Learn</Link>
              <Link href="/lab"><FlaskConical size={17} /> Circuit Lab</Link>
              <Link href="/hdl"><Braces size={17} /> HDL Practice</Link>
              <Link href="/hdl/lab"><CircuitBoard size={17} /> HDL Lab</Link>
              <Link href={user ? "/profile" : "/login"}>{user ? "Your profile" : "Sign in"} <ChevronDown size={15} /></Link>
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}
