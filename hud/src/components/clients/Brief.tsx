"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useBrain } from "@/lib/brain/BrainProvider";
import { invoke, sb } from "@/lib/supabase";
import { must, useLoad } from "@/lib/app/useLoad";
import { fmtDate, friendly } from "@/lib/app/fmt";
import { STATUSES, type Client } from "@/lib/app/data";
import { localDay } from "@/lib/brain/hooks";
import { HudPanel } from "../hud/HudPanel";
import { Badge, ErrorLine, ExtLink, Loading } from "../ui/ui";

type BriefRpc = {
  recent_calls: { call_id: string; note_id: string; title: string; date: string | null; summary: string | null; url: string | null }[];
  open_action_items: { id: string; text: string; owner: string | null; due: string | null; overdue: boolean; note_id: string; title: string }[];
  decisions: { text: string; date: string | null; title: string; note_id: string }[];
  linked_frameworks: { framework_id: string; name: string; use_when: string | null; applied_at: string | null; note_id: string | null }[];
};
type Match = { note_id: string | null; name: string; kind: string; similarity: number; price_range?: string | null; use_when?: string | null };
type Fn = { relevant_frameworks_and_offers?: Match[]; brief?: { text: string } | null; brief_note?: string | null };

/**
 * Pre-call brief (id="brief"; opens itself when the URL hash is #brief). Data: client_brief_data (RPC, owner RLS),
 * the client's open tasks, and semantic framework/offer matches from pre-call-brief with include_brief=false
 * (no AI call). "Add AI summary" asks pre-call-brief for the AI summary; if the AI is paused the brief stays.
 */
export function PreCallBrief({ c, show = false }: { c: Client; show?: boolean }) {
  const { openNote } = useBrain();
  const ref = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(() => show || (typeof window !== "undefined" && window.location.hash === "#brief"));
  const [ai, setAi] = useState<{ busy: boolean; text: string | null; note: string | null }>({ busy: false, text: null, note: null });

  useEffect(() => {
    const onHash = () => { if (location.hash === "#brief") setOpen(true); };
    window.addEventListener("hashchange", onHash);
    if (show || location.hash === "#brief") requestAnimationFrame(() => ref.current?.scrollIntoView({ block: "start" }));
    return () => window.removeEventListener("hashchange", onHash);
  }, [show]);

  const data = useLoad(async () => {
    if (!open) return null;
    const [rpc, tasks, fn] = await Promise.all([
      sb().rpc("client_brief_data", { p_client_id: c.id, p_calls: 5 }),
      sb().from("tasks").select("id, title, status, due_date, project_id, action_item_id").eq("client_id", c.id).neq("status", "done").order("due_date", { ascending: true, nullsFirst: false }),
      invoke<Fn>("pre-call-brief", { client_id: c.id, include_brief: false }),
    ]);
    const b = must(rpc) as unknown as BriefRpc;
    const t = must(tasks);
    // an action item that already became a task is shown once, as the task
    const asTask = new Set(t.map((x) => x.action_item_id).filter(Boolean));
    b.open_action_items = b.open_action_items.filter((a) => !asTask.has(a.id));
    return { b, tasks: t, matches: fn.ok ? fn.data.relevant_frameworks_and_offers ?? [] : [], matchErr: fn.ok ? null : friendly(fn.message) };
  }, [c.id, open]);

  async function addAi() {
    setAi({ busy: true, text: null, note: null });
    const r = await invoke<Fn>("pre-call-brief", { client_id: c.id, include_brief: true });
    if (!r.ok) return setAi({ busy: false, text: null, note: r.status === 503 ? "AI summary unavailable: the AI is paused right now." : friendly(r.message) });
    setAi({ busy: false, text: r.data.brief?.text ?? null, note: r.data.brief?.text ? null : friendly(r.data.brief_note ?? "AI summary unavailable.") });
  }

  const d = data.data;
  const today = localDay();
  const extra = d ? d.matches.filter((m) => !d.b.linked_frameworks.some((f) => f.name === m.name)) : [];
  const last = d?.b.recent_calls[0];
  const overdue = (d?.b.open_action_items.filter((a) => a.overdue).length ?? 0) + (d?.tasks.filter((t) => t.due_date && t.due_date < today).length ?? 0);

  return (
    <details id="brief" ref={ref} className="brief" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="hud-btn">Pre-call brief {open ? "▾" : "▸"}</summary>
      <HudPanel title="Pre-call brief" readout={<button className="hud-btn" onClick={() => void addAi()} disabled={ai.busy || !d}>{ai.busy ? "Writing…" : "Add AI summary"}</button>}>
        <ErrorLine>{data.error}</ErrorLine>
        {open && !d && !data.error && <Loading />}
        {d && (
          <div className="stack">
            {ai.text && <section className="sec"><h3 className="micro">AI summary</h3><p className="prose">{ai.text}</p></section>}
            {ai.note && <p className="notice">{ai.note} The brief below is complete without it.</p>}

            <section className="sec">
              <h3 className="micro">Where things stand</h3>
              <ul className="plain">
                <li>{c.name}{c.company && c.company !== c.name ? ` (${c.company})` : ""} · {c.status}{c.industry ? ` · ${c.industry}` : ""}</li>
                <li>{last ? <>Last call {fmtDate(last.date)}: <button className="linkish" onClick={() => openNote(last.note_id)}>{last.title}</button></> : "No calls recorded yet."}</li>
                <li>{d.tasks.length} open task(s), {d.b.open_action_items.length} open action item(s){overdue ? `, ${overdue} overdue` : ""} · {d.b.decisions.length} past decision(s)</li>
              </ul>
              {last?.summary && <p className="excerpt">{last.summary}</p>}
            </section>

            <Sec title="Recent calls" n={d.b.recent_calls.length}>
              {d.b.recent_calls.map((x) => (
                <div key={x.call_id} className="row-item"><button className="title" onClick={() => openNote(x.note_id)}>{x.title}</button>
                  <span className="meta"><span>{fmtDate(x.date)}</span><ExtLink url={x.url} /></span>
                  {x.summary && <span className="excerpt clamp">{x.summary}</span>}</div>
              ))}
            </Sec>

            <Sec title="Open tasks with this client" n={d.tasks.length + d.b.open_action_items.length}>
              {d.tasks.map((t) => (
                <div key={t.id} className="row-item"><span>{t.title}</span>
                  <span className="meta"><Badge kind="neutral">{STATUSES.find((s) => s[0] === t.status)?.[1] ?? t.status}</Badge>
                    {t.due_date && (t.due_date < today ? <Badge kind="bad">overdue {fmtDate(t.due_date)}</Badge> : <Badge kind="warn">due {fmtDate(t.due_date)}</Badge>)}
                    {t.project_id && <Link className="linkish" href={`/tasks/?project=${t.project_id}`}>project</Link>}</span></div>
              ))}
              {d.b.open_action_items.map((a) => (
                <div key={a.id} className="row-item"><span>{a.text}</span>
                  <span className="meta"><Badge kind="neutral">action item</Badge>{a.owner && <span>{a.owner}</span>}
                    {a.overdue ? <Badge kind="bad">overdue</Badge> : a.due ? <Badge kind="warn">due {fmtDate(a.due)}</Badge> : null}
                    <button className="linkish" onClick={() => openNote(a.note_id)}>{a.title}</button></span></div>
              ))}
            </Sec>

            <Sec title="Past decisions" n={d.b.decisions.length}>
              {d.b.decisions.map((x, i) => <div key={i} className="row-item"><span>{x.text}</span><span className="meta"><span>{fmtDate(x.date)}</span><button className="linkish" onClick={() => openNote(x.note_id)}>{x.title}</button></span></div>)}
            </Sec>

            <Sec title="Matching frameworks & offers" n={d.b.linked_frameworks.length + extra.length}>
              {d.b.linked_frameworks.map((f) => (
                <div key={f.framework_id} className="row-item"><button className="title" onClick={() => f.note_id && openNote(f.note_id)}>{f.name}</button>
                  <span className="meta"><Badge>framework</Badge><Badge kind="ok">applied{f.applied_at ? ` ${fmtDate(f.applied_at)}` : ""}</Badge></span>
                  {f.use_when && <span className="excerpt">Use when: {f.use_when}</span>}</div>
              ))}
              {extra.map((m, i) => (
                <div key={i} className="row-item"><button className="title" onClick={() => m.note_id && openNote(m.note_id)}>{m.name}</button>
                  <span className="meta"><Badge>{m.kind}</Badge><Badge kind="neutral">{Math.round(m.similarity * 100)}% match</Badge>{m.price_range && <span>{m.price_range}</span>}</span>
                  {m.use_when && <span className="excerpt">Use when: {m.use_when}</span>}</div>
              ))}
            </Sec>
            {d.matchErr && <p className="muted small">Semantic matches unavailable: {d.matchErr}</p>}
          </div>
        )}
      </HudPanel>
    </details>
  );
}

function Sec({ title, n, children }: { title: string; n: number; children: React.ReactNode }) {
  return (
    <section className="sec">
      <h3 className="micro">{title} · {n}</h3>
      {n ? <div className="list">{children}</div> : <p className="empty">None.</p>}
    </section>
  );
}
