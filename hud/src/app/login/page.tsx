"use client";
import { useState, type FormEvent } from "react";
import { sb } from "@/lib/supabase";
import { CoreOrb } from "@/components/cosmos/CoreOrb";

/** Same sign-in as the classic app: Supabase email + password. */
export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const { error } = await sb().auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) setErr(error.message);
  }

  return (
    <main className="login">
      <form onSubmit={submit} autoComplete="on" className="hud-panel">
        <CoreOrb busy={busy} size={200} />
        <div style={{ textAlign: "center" }}>
          <h1 className="page-title" style={{ margin: 0 }}>Second Brain</h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>Sign in with your Supabase account.</p>
        </div>
        <label className="field">
          <span className="micro">Email</span>
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          <span className="micro">Password</span>
          <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button className="hud-btn pri" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        <p className="c-err" role="alert" style={{ minHeight: 20, margin: 0 }}>{err}</p>
      </form>
    </main>
  );
}
