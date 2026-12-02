import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, CircuitBoard, LockKeyhole } from "lucide-react";
import { SiteHeader } from "../components/site-header";
import { SiteFooter } from "../components/site-footer";
import { getUser } from "../auth";
import { getGoogleSignInAvailability, getSupabaseConfig } from "../../lib/supabase/config.server";
import { authMessage, safeReturnPath, signInPath, type AuthMode } from "../../lib/auth-policy";
import { AuthForm } from "./auth-form";
import { GoogleSignIn } from "./google-sign-in";
import styles from "./auth.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sign in", description: "Sign in to save your AnaCode progress.", robots: { index: false, follow: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const mode: AuthMode = query.mode === "signup" ? "signup" : query.mode === "reset" ? "reset" : "signin";
  const returnTo = safeReturnPath(query.return_to);
  const [config, user] = await Promise.all([getSupabaseConfig(), getUser()]);
  if (user && mode !== "reset" && !query.error && !query.message) redirect(returnTo);
  const error = authMessage(query.error);
  const message = authMessage(query.message);
  const googleEnabled = config && mode !== "reset" ? await getGoogleSignInAvailability(config) : undefined;

  return <>
    <SiteHeader />
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby="auth-heading">
        <div className={styles.icon}><LockKeyhole size={22} aria-hidden="true" /></div>
        <h1 id="auth-heading">{mode === "signup" ? "Create your account" : mode === "reset" ? "Reset your password" : "Welcome back"}</h1>
        <p className={styles.description}>{mode === "signup" ? "Create an AnaCode account to save your progress." : mode === "reset" ? "Enter your email for a link to choose a new password." : "Sign in to your AnaCode account."}</p>
        {!config && <div className={styles.notice} role="status"><strong>Sign-in is not available yet.</strong><p>AnaCode’s account service is awaiting setup. You can still practice and <Link href="/contribute">submit questions or solutions</Link> without an account.</p></div>}
        {error && <p className={styles.error} role="alert">{error}</p>}
        {message && <p className={styles.success} role="status">{message}</p>}
        {mode !== "reset" && <>
          <GoogleSignIn returnTo={returnTo} disabled={!config || googleEnabled === false} />
          {googleEnabled === false && <p className={styles.providerNotice}>Google sign-in is awaiting provider setup.</p>}
          <p className={styles.divider}>or use email</p>
        </>}
        <AuthForm key={mode} mode={mode} returnTo={returnTo} disabled={!config} />
        <div className={styles.links}>
          {mode === "signin" ? <><Link href={signInPath(returnTo, "reset")}>Forgot password?</Link><p>New to AnaCode? <Link href={signInPath(returnTo, "signup")}>Create an account</Link></p></> : <Link href={signInPath(returnTo)}>Back to sign in</Link>}
        </div>
      </section>
      <aside className={styles.introduction}>
        <div className={styles.workspaceMark}><CircuitBoard size={28} aria-hidden="true" /></div>
        <h2>Keep track of your circuit practice.</h2>
        <p>See your solved challenges and submission history across devices.</p>
        <Link href="/problems" className={styles.practice}>Practice without an account <ArrowRight size={17} aria-hidden="true" /></Link>
      </aside>
    </main>
    <SiteFooter />
  </>;
}
