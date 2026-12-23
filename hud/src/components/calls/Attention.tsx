"use client";
import { useState, type FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { HudPanel } from "../hud/HudPanel";
import { Badge, ErrorLine, Loading } from "../ui/ui";
import { useBrain } from "@/lib/brain/BrainProvider";
import { sb } from "@/lib/supabase";
import { must, useLoad } from "@/lib/app/useLoad";
import { reveal } from "@/lib/app/reveal";
import { addCustomTags, assignClient, ensureClient, useClients, type Client } from "@/lib/app/data";
import { fmtDate, typeLabel } from "@/lib/app/fmt";

export type AttentionRow = { note_id: string; title: string; note_date: string; source_type: string; client_id: string | null; reasons: string[] };

/** Every reason v_untagged_or_stale can return, with its label. */
export const REASON_LABEL: Record<string, string> = {
  no_topic_tags: "no topic tags", not_embedded: "not indexed", embedding_stale: "index stale",
  chunks_missing_embedding: "indexing…", not_auto_tagged: "not AI-tagged", tags_stale: "tags stale",
  no_summary: "no summary", call_without_client: "no client", very_short: "very short",
};
const TAG_REASONS = ["no_topic_tags", "not_auto_tagged", "tags_stale"];
export const INDEX_REASONS = ["not_embedded", "embedding_stale", "chunks_missing_embedding"];

const VIEW_COLS = "note_id, title, note_date, source_type, client_id, reasons";
export function useAttention() {
  return useLoad(async () => must(await sb().from("v_untagged_or_stale").select(VIEW_COLS)) as AttentionRow[], []);
}

/** Notes that need a look (v_untagged_or_stale), each with the most direct fix in place and Dismiss. */
export function Attention({ focus }: { focus?: string | null }) {
  const q = useAttention();
  const clients = useClients();
  const { refetch } = useBrain();
  const reduce = useReducedMotion();

  /** Re-reads one note's row after a fix: gone → the row leaves; otherwise its chips update. */
  async function settle(noteId: string) {
    const { data } = await sb().from("v_untagged_or_stale").select(VIEW_COLS).eq("note_id", noteId).maybeSingle();
    q.setData((rows) => (rows ?? []).flatMap((r) => (r.note_id !== noteId ? [r] : data ? [data as AttentionRow] : [])));
    void refetch();
  }

  return (
    <HudPanel title="Needs attention" readout={q.data ? <span aria-live="polite">{q.data.length}</span> : undefined}>
      <ErrorLine>{q.error}</ErrorLine>
      {q.loading && <Loading />}
      {q.data?.length === 0 && <p className="empty">Everything is tagged, indexed and linked.</p>}
      <div className="list">
        <AnimatePresence initial={false}>
          {q.data?.map((n) => (
            <motion.div key={n.note_id} ref={n.note_id === focus ? reveal : undefined} className={n.note_id === focus ? "spot" : undefined} layout={!reduce} exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, x: 24, transition: { duration: 0.25 } }}>
              <Row n={n} clients={clients.data ?? []} reloadClients={clients.reload} settle={settle} />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </HudPanel>
  );
}

function Row({ n, clients, reloadClients, settle }: { n: AttentionRow; clients: Client[]; reloadClients: () => void; settle: (id: string) => Promise<void> }) {
  const { openNote } = useBrain();
  const reduce = useReducedMotion();
  const [open, setOpen] = useState<"client" | "tags" | "summary" | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const has = (r: string) => n.reasons.includes(r);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      setOpen(null);
      await settle(n.note_id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  const dismiss = (reason?: string) => run(async () => must(await sb().rpc("dismiss_attention", { p_note_id: n.note_id, ...(reason ? { p_reason: reason } : {}) })));

  return (
    <div className="row-item attn">
      <button className="title" onClick={() => openNote(n.note_id)}>{n.title}</button>
      <span className="meta"><span>{fmtDate(n.note_date)}</span><Badge kind="neutral">{typeLabel(n.source_type)}</Badge></span>
      <span className="tagrow">
        <AnimatePresence initial={false}>
          {n.reasons.map((r) => (
            <motion.span key={r} initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, scale: 0.8, transition: { duration: 0.2 } }}>
              <Badge kind="warn">{REASON_LABEL[r] ?? r}</Badge>
            </motion.span>
          ))}
        </AnimatePresence>
      </span>
      <span className="actions">
        {has("call_without_client") && <button className={`hud-btn${open === "client" ? " on" : ""}`} onClick={() => setOpen(open === "client" ? null : "client")} disabled={busy}>Assign client</button>}
        {TAG_REASONS.some(has) && <button className={`hud-btn${open === "tags" ? " on" : ""}`} onClick={() => setOpen(open === "tags" ? null : "tags")} disabled={busy}>Add tags</button>}
        {has("no_summary") && <button className={`hud-btn${open === "summary" ? " on" : ""}`} onClick={() => setOpen(open === "summary" ? null : "summary")} disabled={busy}>Add summary</button>}
        <button className="hud-btn" onClick={() => void dismiss()} disabled={busy} title="Hide these reasons until the note's content changes">Dismiss</button>
      </span>
      {INDEX_REASONS.some(has) && <span className="muted small">Indexing runs automatically every few minutes; this clears by itself.</span>}
      {has("very_short") && <span className="muted small">Under 200 characters, so search has little to match. Capture a fuller note, or dismiss.</span>}
      {open === "client" && <ClientPicker noteId={n.note_id} title={n.title} clients={clients} busy={busy} onPick={(pick) => run(async () => {
        const id = pick.id ?? await ensureClient(pick.name!, clients);
        if (!pick.id) reloadClients();
        await assignClient(n.note_id, id);
      })} />}
      {open === "tags" && <TagInput busy={busy} onSave={(names) => run(async () => {
        await addCustomTags(n.note_id, names);
        // topic/AI-tag reasons only look at AI tags; manual tags answer them, so clear those chips.
        for (const r of TAG_REASONS.filter(has)) must(await sb().rpc("dismiss_attention", { p_note_id: n.note_id, p_reason: r }));
      })} />}
      {open === "summary" && <SummaryInput busy={busy} onSave={(text) => run(async () => must(await sb().from("notes").update({ summary: text }).eq("id", n.note_id).select("id")))} />}
      {err && <span className="c-err" role="alert">{err}</span>}
    </div>
  );
}

type Att = { name?: string; email?: string; role?: string };
const PUBLIC_DOMAINS = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com", "me.com", "proton.me", "protonmail.com", "aol.com", "gmx.com", "mail.com", "example.invalid"]);
const domainOf = (e?: string) => (e?.split("@")[1] ?? "").trim().toLowerCase();
const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Suggests a client for a call from real data only: (1) the same external email on a call that has a client,
 * (2) the same company email domain (personal domains like gmail.com ignored), (3) a client's name or company in the
 * title or an attendee's name/role. Failing those, on a one-on-one it offers a new client named after the external attendee.
 */
function useClientSuggestion(noteId: string, title: string, clients: Client[]) {
  return useLoad(async () => {
    const mine = must(await sb().from("calls").select("attendees").eq("note_id", noteId).maybeSingle()) as { attendees: Att[] } | null;
    const ext = (mine?.attendees ?? []).filter((a) => (a.role ?? "").toLowerCase() !== "internal" && (a.role ?? "").toLowerCase() !== "consultant");
    if (!ext.length && !title) return null;
    const known = must(await sb().from("calls").select("client_id, attendees").not("client_id", "is", null)) as { client_id: string; attendees: Att[] }[];
    const name = (id: string) => clients.find((c) => c.id === id)?.name;
    for (const a of ext) {
      const em = a.email?.trim().toLowerCase();
      const hit = em && known.find((k) => k.attendees?.some((x) => x.email?.trim().toLowerCase() === em));
      if (hit && name(hit.client_id)) return { id: hit.client_id, label: name(hit.client_id)!, why: `${em} was on an earlier call with this client` };
    }
    for (const a of ext) {
      const d = domainOf(a.email);
      if (!d || PUBLIC_DOMAINS.has(d)) continue;
      const hit = known.find((k) => k.attendees?.some((x) => domainOf(x.email) === d));
      if (hit && name(hit.client_id)) return { id: hit.client_id, label: name(hit.client_id)!, why: `same company email domain (${d})` };
    }
    const hay = norm([title, ...ext.map((a) => `${a.name ?? ""} ${a.role ?? ""}`)].join(" "));
    for (const c of clients) {
      for (const k of [c.name, c.company].filter(Boolean) as string[]) {
        const n = norm(k).replace(/\b(d o o|doo|llc|ltd|inc|gmbh)\b/g, "").trim();
        if (n.length >= 3 && hay.includes(n)) return { id: c.id, label: c.name, why: `“${k}” appears in the call title or attendees` };
      }
    }
    // A new-client name only makes sense for a one-on-one; group calls (several externals) get no guess.
    const person = ext.length === 1 ? ext[0].name?.trim() : undefined;
    return person ? { name: person, label: person, why: "no existing client matches; new client named after the external attendee" } : null;
  }, [noteId, title, clients.length]);
}

function ClientPicker({ noteId, title, clients, busy, onPick }: { noteId: string; title: string; clients: Client[]; busy: boolean; onPick: (p: { id?: string; name?: string }) => void }) {
  const [v, setV] = useState("");
  const [name, setName] = useState("");
  const sug = useClientSuggestion(noteId, title, clients).data;
  function submit(e: FormEvent) {
    e.preventDefault();
    if (v === "__new") { if (name.trim()) onPick({ name: name.trim() }); }
    else if (v) onPick({ id: v });
  }
  function applySuggestion() {
    if (!sug) return;
    if ("id" in sug && sug.id) setV(sug.id);
    else { setV("__new"); setName(sug.label); }
  }
  return (
    <form className="frow inline-fix" onSubmit={submit}>
      {sug && (
        <span className="meta" style={{ flexBasis: "100%" }}>
          Suggested: <b>{"id" in sug && sug.id ? sug.label : `new client “${sug.label}”`}</b>
          <span className="muted small">({sug.why})</span>
          <button type="button" className="linkish" onClick={applySuggestion}>Use suggestion</button>
        </span>
      )}
      <select aria-label="Client" value={v} onChange={(e) => setV(e.target.value)} autoFocus>
        <option value="">Choose a client…</option>
        {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        <option value="__new">+ New client…</option>
      </select>
      {v === "__new" && <input aria-label="New client name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Client name" maxLength={200} autoFocus />}
      <button className="hud-btn pri" disabled={busy || !v || (v === "__new" && !name.trim())}>{busy ? "Saving…" : "Save"}</button>
    </form>
  );
}

function TagInput({ busy, onSave }: { busy: boolean; onSave: (names: string[]) => void }) {
  const [v, setV] = useState("");
  return (
    <form className="frow inline-fix" onSubmit={(e) => { e.preventDefault(); onSave(v.split(",")); }}>
      <input className="grow" aria-label="Tags, comma separated" value={v} onChange={(e) => setV(e.target.value)} placeholder="pricing, onboarding, …" autoFocus />
      <button className="hud-btn pri" disabled={busy || !v.trim()}>{busy ? "Saving…" : "Add"}</button>
    </form>
  );
}

function SummaryInput({ busy, onSave }: { busy: boolean; onSave: (text: string) => void }) {
  const [v, setV] = useState("");
  return (
    <form className="stack inline-fix" onSubmit={(e) => { e.preventDefault(); onSave(v.trim()); }}>
      <textarea aria-label="Summary" rows={3} value={v} onChange={(e) => setV(e.target.value)} placeholder="One or two sentences" autoFocus />
      <div><button className="hud-btn pri" disabled={busy || !v.trim()}>{busy ? "Saving…" : "Save summary"}</button></div>
    </form>
  );
}
