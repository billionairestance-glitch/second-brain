"use client";
import { useState, type CSSProperties, type FormEvent, type KeyboardEvent } from "react";
import { invoke } from "@/lib/supabase";
import { localDay } from "@/lib/brain/hooks";
import { friendly } from "@/lib/app/fmt";
import type { Client } from "@/lib/app/data";
import { Seg } from "../ui/ui";

type Mode = "call" | "note" | "link";
type Draft = { mode: Mode; date: string; client: string; title: string; url: string; content: string };
export const emptyDraft = (mode: Mode = "call"): Draft => ({ mode, date: localDay(), client: "", title: "", url: "", content: "" });

const MODES: [Mode, string][] = [["call", "Transcript"], ["note", "Quick note"], ["link", "Link"]];
const FIELD: Record<Mode, [string, string]> = {
  call: ["Transcript", "Paste the call transcript…"],
  note: ["Note", "What is on your mind?"],
  link: ["Notes about the link", "Anything worth remembering"],
};
const STEPS: [string, string][] = [
  ["Saved", "Stored with your secrets removed"], ["Embedded", "Split into chunks for search, within a few minutes"],
  ["Linked", "Matched to the client you named"], ["Tagged", "Topics and a summary on the next AI run"],
];

/**
 * Capture: what to save on the left, what happens to it on the right. Saves through `ingest` with the owner's JWT:
 * { type, origin: "manual", content, title?, client?, url?, occurred_at? } (Transcript = call, the others = meeting_note).
 * On error the typed text stays and the message is shown.
 */
export function CaptureForm({ clients, draft, setDraft, saved, onSaved }: {
  clients: Client[]; draft: Draft; setDraft: (d: Draft) => void; saved: { text: string; client: boolean } | null; onSaved: (msg: { text: string; client: boolean } | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const change = (d: Draft) => { if (saved) onSaved(null); setDraft(d); };
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => change({ ...draft, [k]: e.target.value });
  const [label, hint] = FIELD[draft.mode];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr(null);
    const body: Record<string, string> = { type: draft.mode === "call" ? "call" : "meeting_note", origin: "manual", content: draft.content };
    if (draft.title.trim()) body.title = draft.title.trim();
    if (draft.client.trim()) body.client = draft.client.trim();
    if (draft.mode !== "note" && draft.url.trim()) body.url = draft.url.trim();
    if (draft.date) body.occurred_at = `${draft.date}T12:00:00`;
    const r = await invoke<{ status?: string; chunks?: number; redactions?: number }>("ingest", body);
    setBusy(false);
    if (!r.ok) { setErr(friendly(r.message)); return; }
    onSaved({ client: !!body.client, text: r.data.status === "duplicate" ? "Already in your Second Brain, so the duplicate was skipped." : r.data.redactions ? `Saved. ${r.data.redactions} secret(s) were removed first.` : "Saved. It is in your Second Brain now." });
  }
  const onKey = (e: KeyboardEvent<HTMLFormElement>) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.currentTarget.requestSubmit(); } };
  const stepOk = (i: number) => !!saved && (i === 0 || (i === 2 && saved.client));

  return (
    <div className="capture">
      <div className="card">
        <Seg label="Kind of note" value={draft.mode} options={MODES} onChange={(mode) => change({ ...draft, mode })} />
        <form className="stack" style={{ marginTop: 16 }} onSubmit={submit} onKeyDown={onKey}>
          <div className="fields">
            <label className="field"><span>Title</span><input value={draft.title} onChange={set("title")} placeholder="Defaults to the first line" /></label>
            <label className="field"><span>Date</span><input type="date" value={draft.date} onChange={set("date")} /></label>
            <label className="field"><span>Client</span>
              <input list="capture-clients" value={draft.client} onChange={set("client")} placeholder="Optional; a new name adds one" autoComplete="off" />
              <datalist id="capture-clients">{clients.map((c) => <option key={c.id} value={c.name} />)}</datalist>
            </label>
          </div>
          {draft.mode !== "note" && <label className="field"><span>{draft.mode === "link" ? "Link" : "Recording link"}</span><input type="url" required={draft.mode === "link"} value={draft.url} onChange={set("url")} placeholder={draft.mode === "link" ? "https://…" : "https://… (optional)"} /></label>}
          <label className="field"><span>{label}</span><textarea rows={draft.mode === "call" ? 10 : 7} required value={draft.content} onChange={set("content")} placeholder={hint} /></label>
          <div className="acts" style={{ margin: 0 }}><button className="hud-btn pri" disabled={busy}>{busy ? "Saving…" : "Save to brain"}</button><span className="muted">Ctrl + Enter saves</span></div>
          {err && <p className="c-err" role="alert">{err}</p>}
        </form>
      </div>
      <div className="card">
        <div className="card-h"><span className="lbl">What happens next</span></div>
        <div className="flow">
          {STEPS.map(([t, m], i) => <div key={t} className={`fl${stepOk(i) ? " ok" : busy && i === 0 ? " run" : ""}`} style={{ "--i": i } as CSSProperties}><span className="fdot" /><div><b>{t}</b><small>{m}</small></div></div>)}
        </div>
        <div aria-live="polite">{saved && <div className="saved">{saved.text}</div>}</div>
      </div>
    </div>
  );
}
