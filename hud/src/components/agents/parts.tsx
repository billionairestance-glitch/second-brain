"use client";
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Action as ActionItem } from "@/lib/agents/team";
import { sb } from "@/lib/supabase";
import { useBrain } from "@/lib/brain/BrainProvider";
import { fmtDateTime } from "@/lib/app/fmt";
import { ExtLink } from "@/components/ui/ui";
import { Icon } from "@/components/hud/icons";

export const ROBOT = "M12 4v3M7 7h10a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3zM9.5 13h.01M14.5 13h.01";
export const PEOPLE = "M16 20v-1a4 4 0 0 0-8 0v1M12 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM21 19v-1a3 3 0 0 0-2.5-3M3 19v-1a3 3 0 0 1 2.5-3M17.5 7a2.5 2.5 0 0 1 0 4.6M6.5 7a2.5 2.5 0 0 0 0 4.6";
export const LEFT = "M15 5l-7 7 7 7", RIGHT = "M9 5l7 7-7 7";
export const tint = (c: string) => ({ "--c": c }) as CSSProperties;

/** What went wrong in one sentence. Our own database rules explain themselves (code BO001). */
export const why = (e: { message: string; code?: string }) => (e.code === "BO001" ? `${e.message.replace(/\.$/, "")}.` : `That did not work: ${e.message}`);

/** Keeps Tab inside the dialog or drawer this sits in. */
export function TrapFocus() {
  const at = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const box = at.current?.closest<HTMLElement>("[role=dialog]");
    if (!box) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const all = [...box.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, summary, [tabindex='0']")].filter((x) => !x.hasAttribute("disabled") && x.getClientRects().length);
      if (!all.length) return;
      const now = document.activeElement as HTMLElement, first = all[0], last = all[all.length - 1];
      if (!box.contains(now)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && now === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && now === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return <span ref={at} hidden />;
}

/** Centred form dialog. Escape closes it wherever the focus is; focus goes back where it was. */
export function Dialog({ title, onClose, onSubmit, children }: { title: string; onClose: () => void; onSubmit: () => void; children: ReactNode }) {
  const id = useId(), form = useRef<HTMLFormElement>(null), close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    (form.current?.querySelector<HTMLElement>("input, textarea, button"))?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); before?.focus?.(); };
  }, []);
  return createPortal(
    <div className="ag-scrim pg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form ref={form} className="ag-dlg" role="dialog" aria-modal="true" aria-labelledby={id} noValidate onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
        <TrapFocus />
        <h2 id={id}>{title}</h2>
        {children}
      </form>
    </div>, document.body);
}

export function Copy({ text, children, pri, name }: { text: string; children: ReactNode; pri?: boolean; /** what is copied, for screen readers */ name?: string }) {
  const [done, setDone] = useState<"" | "ok" | "no">("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const copy = () => {
    navigator.clipboard.writeText(text).then(() => setDone("ok"), () => setDone("no")).finally(() => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setDone(""), 2200);
    });
  };
  return (
    <button type="button" className={`hud-btn sm${pri ? " pri" : ""}`} onClick={copy} aria-label={name && !done ? name : undefined}>
      <span aria-live="polite">{done === "ok" ? "Copied" : done === "no" ? "Not copied" : children}</span>
    </button>
  );
}

const APPROVAL: Record<string, [string, string]> = { pending: ["Waiting for you", "warn"], approved: ["Approved", "ok"], rejected: ["Rejected", "err"] };
const REVIEW: Record<string, [string, string]> = { waiting: ["Head has not checked it yet", ""], ready: ["Head says it is ready", "ok"], changes: ["Head asked for changes", "warn"] };

/** One logged result. Everything in it was written by a bot, so it is always shown as plain text. */
export function ActionCard({ a, by, onDone }: { a: ActionItem; /** agent name, where it is not clear from the place */ by?: ReactNode; onDone: () => void }) {
  const { pushToast } = useBrain();
  const [note, setNote] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const id = useId(), pending = a.approval === "pending";
  async function decide(p_decision: "approved" | "rejected") {
    setBusy(true); setErr("");
    const r = await sb().rpc("decide_agent_action", { p_action_id: a.id, p_decision, p_note: note.trim() || undefined });
    setBusy(false);
    if (r.error) return setErr(why(r.error));
    pushToast({ level: "info", title: r.data ? (p_decision === "approved" ? "Approved" : "Rejected") : "Already decided", body: r.data ? "The bot hears about it the next time it checks in." : undefined });
    onDone();
  }
  const s = APPROVAL[a.approval], v = pending || a.review === "changes" ? REVIEW[a.review] : undefined;
  return (
    <article className="ag-act">
      <header><b>{a.title}</b>{s && <span className={`chip ${s[1]}`}>{s[0]}</span>}</header>
      <p className="ag-meta">{by}{by && " · "}{a.kind.replace(/_/g, " ")} · <time dateTime={a.created_at}>{fmtDateTime(a.created_at)}</time></p>
      {a.body && <p className="ag-body">{a.body}</p>}
      {a.url && <ExtLink url={a.url}>Open the link ↗</ExtLink>}
      {v && <p className="ag-rev"><span className={`chip ${v[1]}`}>{v[0]}</span>{a.review_note && <span>{a.review_note}</span>}</p>}
      {a.decision_note && <p className="ag-meta">Your note: {a.decision_note}</p>}
      {pending && (
        <div className="ag-dec">
          <label className="sr-only" htmlFor={id}>Note for the bot about {a.title}</label>
          <input id={id} className="ag-in" value={note} maxLength={500} autoComplete="off" placeholder="Note for the bot (optional)" onChange={(e) => setNote(e.target.value)} />
          <button type="button" className="hud-btn sm pri" disabled={busy} onClick={() => void decide("approved")}>Approve</button>
          <button type="button" className="hud-btn sm" disabled={busy} onClick={() => void decide("rejected")}>Reject</button>
        </div>
      )}
      {err && <p className="ag-err" role="alert">{err}</p>}
    </article>
  );
}
export const Back = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => <button type="button" className="ag-x" onClick={onClick}><Icon d={LEFT} size={13} />{children}</button>;
