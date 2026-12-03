"use client";
import { useState, type FormEvent } from "react";
import { sb } from "@/lib/supabase";
import { HudPanel } from "@/components/hud/HudPanel";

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
      <HudPanel title="BILLY OS // AUTH" readout="SECURE LINK">
        <form onSubmit={submit} autoComplete="on">
          <h1 className="h-display" style={{ fontSize: 24, fontWeight: 900 }}>SECOND BRAIN</h1>
          <p className="muted" style={{ margin: 0 }}>Sign in with your Supabase account.</p>
          <label className="field">
            <span className="micro">EMAIL</span>
            <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="field">
            <span className="micro">PASSWORD</span>
            <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <button className="hud-btn on" disabled={busy}>{busy ? "LINKING…" : "SIGN IN"}</button>
          <p className="c-err" role="alert" style={{ minHeight: 20, margin: 0 }}>{err}</p>
        </form>
      </HudPanel>
    </main>
  );
}
