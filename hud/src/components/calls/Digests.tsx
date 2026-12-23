"use client";
import { useState } from "react";
import { HudPanel } from "../hud/HudPanel";
import { Badge, ErrorLine, Loading, Seg } from "../ui/ui";
import { sb } from "@/lib/supabase";
import { must, useLoad } from "@/lib/app/useLoad";
import { fmtDate } from "@/lib/app/fmt";
import { reveal } from "@/lib/app/reveal";
import { DIGEST_SCHEDULE, useRunWeeklyReview } from "./weekly";

/** Opens the digest a notification points to (once; it can be closed again). */
const openUp = (el: HTMLDetailsElement | null) => { if (el && !el.dataset.seen) { el.open = true; reveal(el); } };

type Digest = { id: string; kind: string; period_start: string; period_end: string | null; summary: string | null; content: unknown };

/** Weekly reviews and daily digests, newest first. */
export function Digests({ focus }: { focus?: string | null }) {
  const [picked, setKind] = useState<"weekly" | "daily" | null>(null);
  const weekly = useRunWeeklyReview();
  const q = useLoad(async () => must(await sb().from("digests").select("*").order("period_start", { ascending: false }).limit(200)) as unknown as Digest[], []);
  const n = { weekly: q.data?.filter((d) => d.kind === "weekly").length ?? 0, daily: q.data?.filter((d) => d.kind === "daily").length ?? 0 };
  // a notification opens the list its digest is in
  const kind = picked ?? (q.data?.find((d) => d.id === focus)?.kind === "daily" ? "daily" : "weekly");
  const rows = q.data?.filter((d) => d.kind === kind);

  return (
    <HudPanel title="Digests" readout={kind === "weekly"
      ? <button className="hud-btn pri" onClick={() => void weekly.run()} disabled={weekly.running}>{weekly.running ? "Running…" : "Run weekly review now"}</button>
      : undefined}>
      <div className="frow" style={{ marginBottom: 10 }}>
        <Seg label="Digest type" value={kind} onChange={setKind} options={[["weekly", `Weekly ${n.weekly}`], ["daily", `Daily ${n.daily}`]]} />
      </div>
      <p className="muted small" style={{ margin: "0 0 8px" }}>{DIGEST_SCHEDULE[kind]}</p>
      <ErrorLine>{q.error}</ErrorLine>
      {q.loading && <Loading />}
      {rows?.length === 0 && <p className="empty">No {kind} digests yet.</p>}
      <div className="list">{rows?.map((d) => <DigestItem key={d.id} d={d} focus={d.id === focus} />)}</div>
    </HudPanel>
  );
}

function DigestItem({ d, focus }: { d: Digest; focus: boolean }) {
  const c = d.content && typeof d.content === "object" && !Array.isArray(d.content) ? (d.content as Record<string, unknown>) : null;
  const detail = c ? Object.entries(c).filter(([k, v]) => k !== "summary" && ((typeof v === "string" && v.trim()) || typeof v === "number" || (Array.isArray(v) && v.length))) : [];
  return (
    <details ref={focus ? openUp : undefined} className={`row-item digest${focus ? " spot" : ""}`}>
      <summary>
        <span className="meta"><Badge kind={d.kind === "weekly" ? "" : "neutral"}>{d.kind}</Badge>
          <span>{d.kind === "weekly" ? `${fmtDate(d.period_start)} – ${fmtDate(d.period_end)}` : fmtDate(d.period_start)}</span></span>
        <span className="excerpt clamp">{d.summary ?? ""}</span>
      </summary>
      <div className="stack" style={{ marginTop: 8 }}>
        <p className="prose">{d.summary ?? ""}</p>
        {detail.map(([k, v]) => (
          <section key={k} className="sec"><h3 className="micro">{k.replaceAll("_", " ")}</h3>
            {Array.isArray(v)
              ? <ul className="plain">{v.slice(0, 50).map((x, i) => <li key={i}>{typeof x === "object" && x ? String((x as Record<string, unknown>).title ?? (x as Record<string, unknown>).text ?? (x as Record<string, unknown>).name ?? JSON.stringify(x)) : String(x)}</li>)}</ul>
              : <p className="prose">{String(v)}</p>}
          </section>
        ))}
      </div>
    </details>
  );
}
