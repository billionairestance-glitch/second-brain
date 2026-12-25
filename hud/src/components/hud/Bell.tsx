"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { useNotices, type Notice, type NoticeKind } from "@/lib/app/notifications";
import { sb } from "@/lib/supabase";
import { useBrain } from "@/lib/brain/BrainProvider";
import { Icon, ICON } from "./icons";

const LOOK: Record<NoticeKind, [string, string]> = {
  call: [ICON.calls, "#c9c2ff"],
  digest: ["M5 4h14v16H5zM9 9h6M9 13h6M9 17h3", "#5ad1ff"],
  note: ["M12 8v5M12 16.5v.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "#ffb35c"],
  task: [ICON.tasks, "#ff7a92"],
  project: ["M3 7h7l2 2h9v10H3z", "#8b7cff"],
  idea: ["M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3z", "#5fd39a"],
  approval: ["M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9 12l2 2 4-4", "#ffb35c"],
  agent: [ICON.agents, "#8b7cff"],
  system: ["M12 4 2.5 20h19zM12 10v4M12 17v.01", "#ffb35c"],
};

function ago(iso: string) {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60e3));
  if (min < 1) return "now";
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ago`;
  const d = Math.floor(min / 1440);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

/** Makes the address new each time, so following the same item twice opens its task or note again. */
const anew = (href: string) => (href.includes("?") ? `${href}&n=${Date.now().toString(36)}` : href);

/** The bell: everything that needs the owner. Closing the list (or following an item) marks it all as read, and what is read is not shown again. */
export function Bell() {
  const { list, unread, markRead, error, reload } = useNotices(), { pushToast } = useBrain();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const n = unread.size;

  const close = (refocus = true) => { setOpen(false); markRead(); if (refocus) btn.current?.focus(); };
  const follow = (e: MouseEvent, href: string) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    close(false);
    router.push(anew(href));
  };
  async function remove({ table, id, ask }: NonNullable<Notice["remove"]>) {
    if (!window.confirm(ask)) return;
    const r = table === "agents" ? await sb().from("agents").update({ retired_at: new Date().toISOString() }).eq("id", id) : await sb().from("agent_departments").delete().eq("id", id);
    if (r.error) pushToast({ level: "error", title: "Not removed", body: r.error.message });
    reload();
  }
  const latest = useRef(close);
  useEffect(() => { latest.current = close; });
  useEffect(() => {
    if (!open) return;
    box.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") latest.current(); };
    const down = (e: PointerEvent) => { const t = e.target as Node; if (!box.current?.contains(t) && !btn.current?.contains(t)) latest.current(false); };
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", down);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("pointerdown", down); };
  }, [open]);

  const fresh = list?.filter((x) => unread.has(x.id));
  const row = (x: Notice) => {
    const [d, color] = LOOK[x.kind];
    return (
      <li key={x.id}>
        <Link className="nt" href={x.href} onClick={(e) => follow(e, x.href)}>
          <span className="nt-i" style={{ color }}><Icon d={d} size={15} /></span>
          <span className="nt-m"><b>{x.title}</b><span>{x.body}</span></span>
          <time dateTime={x.at}>{ago(x.at)}</time>
        </Link>
        {x.remove && <button type="button" className="hud-btn ghost sm nt-rm" onClick={() => void remove(x.remove!)} aria-label={`Remove: ${x.title}`}>Remove</button>}
      </li>
    );
  };
  return (
    <>
      <button ref={btn} type="button" className="ibtn" aria-haspopup="dialog" aria-expanded={open} onClick={() => (open ? close() : setOpen(true))}
        aria-label={`Notifications${n ? `, ${n} unread` : ""}`}>
        <Icon d={ICON.bell} />{n > 0 && <span className="n" aria-hidden>{n > 99 ? "99+" : n}</span>}
      </button>
      {open && createPortal(
        <div ref={box} className="notices" role="dialog" aria-label="Notifications" tabIndex={-1}>
          <div className="nt-h"><b>Notifications</b><button type="button" className="hud-btn ghost sm" onClick={() => close()}>Close</button></div>
          {error && <p className="c-err" role="alert">{error}</p>}
          {!list && !error && <p className="empty">Loading…</p>}
          {fresh?.length === 0 && <p className="empty">Nothing new.</p>}
          {!!fresh?.length && <ul>{fresh.map(row)}</ul>}
        </div>, document.body)}
    </>
  );
}
