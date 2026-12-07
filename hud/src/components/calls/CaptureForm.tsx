"use client";
import { useState, type FormEvent } from "react";
import { invoke } from "@/lib/supabase";
import { localDay } from "@/lib/brain/hooks";
import { friendly } from "@/lib/app/fmt";
import type { Client } from "@/lib/app/data";

type Draft = { type: "call" | "meeting_note"; date: string; client: string; title: string; url: string; content: string };
export const emptyDraft = (): Draft => ({ type: "call", date: localDay(), client: "", title: "", url: "", content: "" });

/**
 * Record a note through `ingest` with the owner's JWT. Body shape is the classic app's:
 * { type, origin: "manual", content, title?, client?, url?, occurred_at? }.
 * On error the typed text stays and the message is shown.
 */
export function CaptureForm({ clients, draft, setDraft, onSaved }: {
  clients: Client[]; draft: Draft; setDraft: (d: Draft) => void; onSaved: (msg: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const body: Record<string, string> = { type: draft.type, origin: "manual", content: draft.content };
    if (draft.title.trim()) body.title = draft.title.trim();
    if (draft.client.trim()) body.client = draft.client.trim();
    if (draft.url.trim()) body.url = draft.url.trim();
    if (draft.date) body.occurred_at = `${draft.date}T12:00:00`;
    const r = await invoke<{ status?: string; chunks?: number; redactions?: number }>("ingest", body);
    setBusy(false);
    if (!r.ok) { setErr(friendly(r.message)); return; }
    onSaved(r.data.status === "duplicate" ? "Already in your Second Brain (duplicate skipped)" : r.data.redactions ? `Note saved · ${r.data.redactions} secret(s) redacted` : "Note saved");
  }

  return (
    <form className="stack form" onSubmit={submit}>
      <div className="frow">
        <label className="field"><span className="micro">Type</span>
          <select value={draft.type} onChange={set("type")}><option value="call">Call</option><option value="meeting_note">Meeting note</option></select>
        </label>
        <label className="field"><span className="micro">Date</span><input type="date" value={draft.date} onChange={set("date")} /></label>
        <label className="field grow"><span className="micro">Client</span>
          <input list="capture-clients" value={draft.client} onChange={set("client")} placeholder="optional · type a new name to create one" autoComplete="off" />
          <datalist id="capture-clients">{clients.map((c) => <option key={c.id} value={c.name} />)}</datalist>
        </label>
      </div>
      <label className="field"><span className="micro">Title</span><input value={draft.title} onChange={set("title")} placeholder="optional, defaults to first line" /></label>
      <label className="field"><span className="micro">Link</span><input type="url" value={draft.url} onChange={set("url")} placeholder="https://… (recording, doc), optional" /></label>
      <label className="field"><span className="micro">Content</span>
        <textarea rows={10} required value={draft.content} onChange={set("content")} placeholder="Type or paste your notes or transcript. Secrets (API keys, passwords) are redacted automatically before anything is stored." />
      </label>
      <div className="frow">
        <button className="hud-btn pri" disabled={busy}>{busy ? "Saving…" : "Save note"}</button>
        {err && <span className="c-err" role="alert">{err}</span>}
      </div>
    </form>
  );
}
