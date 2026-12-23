"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { sb } from "@/lib/supabase";
import { useBrain } from "@/lib/brain/BrainProvider";
import { OWNER_NAME, queueOf, TZ, useSubsystems } from "@/lib/brain/hooks";
import { useLoad } from "@/lib/app/useLoad";
import { GlobalSearch } from "./GlobalSearch";

const ICON = {
  deck: "M3 11l9-7 9 7M5 10v10h14V10",
  calls: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z",
  tasks: "M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2",
  clients: "M16 20v-1a4 4 0 0 0-8 0v1M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 20v-1a3 3 0 0 0-2-2.8M4 20v-1a3 3 0 0 1 2-2.8",
  library: "M5 4h5v16H5zM14 4l5 1-3 15-5-1z",
  ask: "M4 5h16v11H9l-5 4z",
  plus: "M12 5v14M5 12h14",
  bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0",
  menu: "M4 6h16M4 12h16M4 18h16",
};

export function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

/** Notes that need a look (v_untagged_or_stale, owner RLS): the Calls badge and the bell. Reloads when data changes. */
export function useAttentionCount() {
  const q = useLoad(async () => {
    const r = await sb().from("v_untagged_or_stale").select("note_id", { count: "exact", head: true });
    if (r.error) throw new Error(r.error.message);
    return r.count ?? 0;
  }, []);
  return q.data;
}

/** One line of real system status from the latest pipeline log rows (see useSubsystems). */
export function useSystemStatus() {
  const subs = useSubsystems();
  return useMemo(() => {
    const bad = subs.filter((s) => s.status === "warn" || s.status === "error");
    if (subs.length === 0) return { level: "offline" as const, label: "Linking…", short: "Linking…", tip: "" };
    if (!bad.length) return { level: "ok" as const, label: "All systems online", short: "AI online", tip: "" };
    const tip = bad.map((s) => `${s.name}: ${s.noCredits ? "Gemini free quota used up (resets at midnight Pacific)" : s.note ?? s.status}`).join("\n");
    return bad.every((s) => s.noCredits)
      ? { level: "warn" as const, label: "AI paused · quota used", short: "AI paused · quota used", tip }
      : { level: "warn" as const, label: `${bad.length} degraded`, short: `${bad.length} system${bad.length === 1 ? "" : "s"} degraded`, tip };
  }, [subs]);
}

function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  const path = usePathname() ?? "/";
  const { snap, setCaptureOpen } = useBrain();
  const attention = useAttentionCount();
  const status = useSystemStatus();
  const openItems = useMemo(() => (snap ? queueOf(snap).items.length : null), [snap]);
  const owner = useOwner();
  const main: NavItem[] = [
    { label: "Deck", href: "/", icon: ICON.deck },
    { label: "Ask", href: "/ask/", icon: ICON.ask },
  ];
  const work: NavItem[] = [
    { label: "Tasks & projects", href: "/tasks/", icon: ICON.tasks, badge: openItems, badgeLabel: "open items: your open tasks plus your open action items from calls" },
    { label: "Calls", href: "/calls/", icon: ICON.calls, badge: attention, warn: true, badgeLabel: "notes need attention" },
    { label: "Clients", href: "/clients/", icon: ICON.clients, badge: snap?.clients.length, badgeLabel: "clients" },
    { label: "Library", href: "/library/", icon: ICON.library, badge: snap ? snap.offers.length + snap.frameworks.length : null, badgeLabel: "frameworks and offers" },
  ];
  const item = (n: NavItem) => {
    const active = n.href === "/" ? path === "/" : path.startsWith(n.href.replace(/\/$/, ""));
    const show = typeof n.badge === "number" && (n.badge > 0 || !n.warn);
    return (
      <Link key={n.href} className="nav-a" href={n.href} aria-current={active ? "page" : undefined} onClick={onNavigate}>
        <Icon d={n.icon} size={16} /><span>{n.label}</span>
        {show && <span className={`bd${n.warn ? " w" : ""}`}>{n.badge}<span className="sr-only"> {n.badgeLabel}</span></span>}
      </Link>
    );
  };
  return (
    <aside className="side">
      <Link className="brand" href="/" onClick={onNavigate} aria-label="Second Brain, go to the deck">
        <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden>
          <path d="M12 2 21 7v10l-9 5-9-5V7z" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <path d="M12 2v20M3 7l9 5 9-5" fill="none" stroke="currentColor" strokeWidth="1" opacity=".6" />
          <circle cx="12" cy="12" r="2.6" fill="#ff5fa2" />
        </svg>
        <span>Second Brain</span>
      </Link>
      <GlobalSearch onPick={onNavigate} />
      <nav className="nav-g" aria-label="Pages">
        {main.map(item)}
        <span className="nav-l">Work</span>
        {work.map(item)}
      </nav>
      <SideProjects onNavigate={onNavigate} />
      <button className="hud-btn pri capture-btn" onClick={() => { onNavigate(); setCaptureOpen(true); }} aria-keyshortcuts="c" title="Capture a note (C)">
        <Icon d={ICON.plus} size={15} />Capture
      </button>
      <div className="me">
        <span className="av" aria-hidden>{(owner?.name ?? "").slice(0, 1)}</span>
        <div><b>{owner?.name ?? "…"}</b>
          <button type="button" onClick={() => void sb().auth.signOut()} title={owner?.email ? `Signed in as ${owner.email}` : undefined}>Sign out</button></div>
        <Link className={`ai${status.level === "ok" ? " ok" : ""}`} href="/logs/" onClick={onNavigate} title={status.tip || "System log"} aria-label={`System status: ${status.label}. Open the system log.`}><i />{status.short.split(" · ")[0].replace(/ systems? /, " ")}</Link>
      </div>
    </aside>
  );
}

type NavItem = { label: string; href: string; icon: string; badge?: number | null; warn?: boolean; badgeLabel?: string };
const PJ_COLORS = ["#8b7cff", "#5ad1ff", "#ffb35c", "#5fd39a"];

/** Running projects with finished / all tasks; the four that end soonest. */
function SideProjects({ onNavigate }: { onNavigate: () => void }) {
  const q = useLoad(async () => {
    const r = await sb().from("projects").select("id, name, tasks(status)").neq("status", "done").order("end_date", { nullsFirst: false }).limit(4);
    if (r.error) throw new Error(r.error.message);
    return r.data;
  }, []);
  if (!q.data?.length) return null;
  return (
    <nav className="nav-g" aria-label="Running projects">
      <span className="nav-l">Projects</span>
      {q.data.map((p, i) => (
        <Link key={p.id} className="pj" href={`/tasks/?project=${p.id}`} title={p.name} onClick={onNavigate}>
          <i style={{ background: PJ_COLORS[i] }} /><span>{p.name}</span>
          {p.tasks.length > 0 && <small>{p.tasks.filter((t) => t.status === "done").length}/{p.tasks.length}<span className="sr-only"> tasks done</span></small>}
        </Link>
      ))}
    </nav>
  );
}

function useNow() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => { clearTimeout(first); clearInterval(id); };
  }, []);
  return now;
}

function useOwner() {
  const [who, setWho] = useState<{ name: string; email: string } | null>(null);
  useEffect(() => {
    let alive = true;
    void sb().auth.getSession().then(({ data }) => {
      const u = data.session?.user;
      if (!alive || !u) return;
      setWho({ name: OWNER_NAME, email: u.email ?? "" });
    });
    return () => { alive = false; };
  }, []);
  return who;
}

function TopBar({ onMenu }: { onMenu: () => void }) {
  const now = useNow();
  const path = usePathname();
  const { snap } = useBrain();
  const open = useMemo(() => (snap ? queueOf(snap).items.length : null), [snap]);
  const status = useSystemStatus();
  const attention = useAttentionCount();
  const f = (o: Intl.DateTimeFormatOptions) => (now ? new Intl.DateTimeFormat("en-GB", { timeZone: TZ, ...o }).format(now) : "");
  return (
    <header className="top">
      <button className="ibtn menu-btn" onClick={onMenu} aria-label="Open navigation"><Icon d={ICON.menu} /></button>
      <Link className={`chipst${status.level === "ok" ? " ok" : ""}`} href="/logs/" title={status.tip || "System log"} aria-label={`System status: ${status.label}. Open the system log.`}>
        <span className="dotw" style={{ "--c": status.level === "ok" ? "var(--ok)" : status.level === "offline" ? "var(--dim)" : "var(--warn)" } as CSSProperties} />
        System status · {status.label}
      </Link>
      {path === "/" && open !== null && (
        <Link className="obj" href="/tasks/"><i /><span><b>{open} open task{open === 1 ? "" : "s"}</b> today →</span></Link>
      )}
      <div className="clock" aria-label="Belgrade time">
        <small suppressHydrationWarning>{f({ weekday: "long", day: "numeric", month: "long", year: "numeric" })} · Belgrade</small>
        <b suppressHydrationWarning>{f({ hour: "2-digit", minute: "2-digit", second: "2-digit" }) || "--:--:--"}</b>
      </div>
      <Link className="ibtn" href="/calls/#attention" aria-label={`${attention ?? 0} notes need attention`}>
        <Icon d={ICON.bell} />{!!attention && <span className="n" aria-hidden>{attention}</span>}
      </Link>
    </header>
  );
}

/** Signed-in frame for every page: sidebar (search, nav, projects, capture, owner) + top bar (status, clock, bell). */
export function AppShell({ children }: { children: ReactNode }) {
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => {
    if (!navOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setNavOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOpen]);
  return (
    <div className={`shell${navOpen ? " nav-open" : ""}`}>
      <Sidebar onNavigate={() => setNavOpen(false)} />
      {navOpen && <div className="nav-scrim" onClick={() => setNavOpen(false)} aria-hidden />}
      <div className="shell-col">
        <TopBar onMenu={() => setNavOpen(true)} />
        {children}
      </div>
    </div>
  );
}
