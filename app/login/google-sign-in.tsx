"use client";

import Image from "next/image";
import { useState } from "react";
import { authMessage } from "../../lib/auth-policy";
import googleSignIn from "./google-sign-in.png";
import styles from "./auth.module.css";

export function GoogleSignIn({ returnTo, disabled }: { returnTo: string; disabled: boolean }) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signIn() {
    setPending(true);
    setFailed(false);
    try {
      const response = await fetch("/auth/actions/google", {
        method: "POST",
        body: new URLSearchParams({ return_to: returnTo }),
        redirect: "error",
      });
      if (!response.ok) throw new Error("Google sign-in request failed.");
      const { location } = await response.json() as { location?: unknown };
      if (typeof location !== "string" || !location) throw new Error("Google sign-in destination missing.");
      window.location.assign(location);
    } catch {
      setFailed(true);
      setPending(false);
    }
  }

  return <div className={styles.googleForm}>
    <button className={styles.googleButton} type="button" disabled={disabled || pending} aria-busy={pending} aria-label="Sign in with Google" onClick={signIn}>
      <Image src={googleSignIn} alt="" width={198} height={44} unoptimized />
    </button>
    {failed && <p className={styles.error} role="alert">{authMessage("google_signin")}</p>}
  </div>;
}
