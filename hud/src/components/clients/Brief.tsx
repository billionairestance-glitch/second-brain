"use client";
import { useBrain } from "@/lib/brain/BrainProvider";
import { fmtDate, friendly } from "@/lib/app/fmt";
import { Badge, ExtLink } from "../ui/ui";

export type BriefData = {
  open_action_items?: { text: string; owner: string | null; due: string | null; overdue: boolean; note_id: string; title: string }[];
  recent_calls?: { note_id: string; title: string; date: string | null; summary: string | null; url: string | null }[];
  decisions?: { text: string; date: string | null; title: string }[];
  relevant_frameworks_and_offers?: { note_id: string | null; name: string; kind: string; similarity: number; price_range?: string | null; use_when?: string | null }[];
  brief?: { text: string } | null;
  brief_note?: string | null;
};

/** Renders a pre-call-brief response (classic layout). */
export function BriefView({ b }: { b: BriefData }) {
  const { openNote } = useBrain();
  return (
    <div className="stack">
      {b.brief?.text && <section className="sec"><h3 className="micro">AI brief</h3><p className="prose">{b.brief.text}</p></section>}
      {b.brief_note && <p className="notice">{friendly(b.brief_note)} The data below is complete.</p>}
      <Sec title="Open action items" n={b.open_action_items?.length}>
        {b.open_action_items?.map((a, i) => (
          <div key={i} className="row-item"><span>{a.text}</span>
            <span className="meta">{a.owner && <span>{a.owner}</span>}{a.overdue ? <Badge kind="bad">overdue</Badge> : a.due ? <Badge kind="warn">due {a.due}</Badge> : null}
              <button className="linkish" onClick={() => openNote(a.note_id)}>{a.title}</button></span></div>
        ))}
      </Sec>
      <Sec title="Recent calls" n={b.recent_calls?.length}>
        {b.recent_calls?.map((c) => (
          <div key={c.note_id} className="row-item"><button className="title" onClick={() => openNote(c.note_id)}>{c.title}</button>
            <span className="meta"><span>{fmtDate(c.date)}</span><ExtLink url={c.url} /></span>
            {c.summary && <span className="excerpt clamp">{c.summary}</span>}</div>
        ))}
      </Sec>
      <Sec title="Past decisions" n={b.decisions?.length}>
        {b.decisions?.map((d, i) => <div key={i} className="row-item"><span>{d.text}</span><span className="meta"><span>{fmtDate(d.date)}</span><span>{d.title}</span></span></div>)}
      </Sec>
      <Sec title="Most relevant frameworks & offers" n={b.relevant_frameworks_and_offers?.length}>
        {b.relevant_frameworks_and_offers?.map((r, i) => (
          <div key={i} className="row-item"><button className="title" onClick={() => r.note_id && openNote(r.note_id)}>{r.name}</button>
            <span className="meta"><Badge>{r.kind}</Badge><Badge kind="neutral">{Math.round(r.similarity * 100)}% match</Badge>{r.price_range && <span>{r.price_range}</span>}</span>
            {r.use_when && <span className="excerpt">Use when: {r.use_when}</span>}</div>
        ))}
      </Sec>
    </div>
  );
}

export function Sec({ title, n, children }: { title: string; n?: number; children: React.ReactNode }) {
  return (
    <section className="sec">
      <h3 className="micro">{title}</h3>
      {n ? <div className="list">{children}</div> : <p className="empty">None.</p>}
    </section>
  );
}
