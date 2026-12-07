"use client";
import { useState, type FormEvent } from "react";
import { sb } from "@/lib/supabase";
import { must } from "@/lib/app/useLoad";
import type { Client, Scheduled } from "@/lib/app/data";

const pad = (n: number) => String(n).padStart(2, "0");
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Create / edit a scheduled call (same row shape as the classic app). */
export function ScheduleForm({ call, clients, onDone }: { call: Scheduled | null; clients: Client[]; onDone: () => void }) {
  const [v, setV] = useState({
    title: call?.title ?? "",
    start: call?.starts_at ? toLocalInput(call.starts_at) : "",
    dur: String(call?.duration_min ?? 30),
    client: call?.client_id ?? "",
    url: call?.meeting_url ?? "",
    agenda: call?.agenda ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const row = {
      title: v.title.trim(),
      starts_at: new Date(v.start).toISOString(),
      duration_min: Number(v.dur) || 30,
      client_id: v.client || null,
      meeting_url: v.url.trim() || null,
      agenda: v.agenda.trim() || null,
    };
    try {
      must(call ? await sb().from("scheduled_calls").update(row).eq("id", call.id) : await sb().from("scheduled_calls").insert(row));
      onDone();
    } catch (err) {
      setBusy(false);
      setMsg(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <form className="stack form" onSubmit={submit}>
      <label className="field"><span className="micro">Title</span><input required value={v.title} onChange={set("title")} placeholder="e.g. Northwind pricing follow-up" /></label>
      <div className="frow">
        <label className="field grow"><span className="micro">Starts</span><input type="datetime-local" required value={v.start} onChange={set("start")} /></label>
        <label className="field"><span className="micro">Minutes</span><input type="number" min={5} max={600} value={v.dur} onChange={set("dur")} /></label>
      </div>
      <label className="field"><span className="micro">Client</span>
        <select value={v.client} onChange={set("client")}><option value="">No client</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      </label>
      <label className="field"><span className="micro">Meeting link</span><input type="url" value={v.url} onChange={set("url")} placeholder="https://…" /></label>
      <label className="field"><span className="micro">Agenda</span><textarea rows={4} value={v.agenda} onChange={set("agenda")} /></label>
      <p className="muted small">When the recording arrives (same client, within ±3 hours) this call is marked done and linked automatically.</p>
      <div className="frow"><button className="hud-btn pri" disabled={busy}>{busy ? "Saving…" : "Save"}</button>{msg && <span className="c-err">{msg}</span>}</div>
    </form>
  );
}
