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
  mic: "M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0",
  menu: "M4 6h16M4 12h16M4 18h16",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
};

export function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={d} />
    </svg>
  );
}

/** Notes that need a look (v_untagged_or_stale, owner RLS): the Calls badge and the bell. Reloads when data changes. */
function useAttentionCount() {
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

const EQ = Array.from({ length: 12 }, (_, i) => ({ animationDelay: `${(-(i * 0.17) % 1.1).toFixed(2)}s` }) as CSSProperties);

function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  const path = usePathname() ?? "/";
  const { snap, setCaptureOpen } = useBrain();
  const attention = useAttentionCount();
  const status = useSystemStatus();
  const openItems = useMemo(() => (snap ? queueOf(snap).items.length : null), [snap]);
  const nav: { label: string; href: string; icon: string; badge?: number | null; warn?: boolean; badgeLabel?: string }[] = [
    { label: "Deck", href: "/", icon: ICON.deck },
    { label: "Calls", href: "/calls/", icon: ICON.calls, badge: attention, warn: true, badgeLabel: "notes need attention" },
    { label: "Tasks & projects", href: "/tasks/", icon: ICON.tasks, badge: openItems, badgeLabel: "open items: your open tasks plus your open action items from calls" },
    { label: "Clients", href: "/clients/", icon: ICON.clients, badge: snap?.clients.length, badgeLabel: "clients" },
    { label: "Library", href: "/library/", icon: ICON.library, badge: snap ? snap.offers.length + snap.frameworks.length : null, badgeLabel: "frameworks and offers" },
    { label: "Ask", href: "/ask/", icon: ICON.ask },
  ];
  return (
    <nav className="side" aria-label="Main">
      <Link className="brand" href="/" onClick={onNavigate} aria-label="Second Brain, go to the deck">
        <svg className="brand-ring" viewBox="0 0 44 44" aria-hidden>
          <circle cx="22" cy="22" r="20" fill="none" stroke="#2EB8FF" strokeOpacity=".35" strokeWidth="1" />
          <circle className="r" cx="22" cy="22" r="17" fill="none" stroke="#3FC8FF" strokeWidth="2" strokeDasharray="20 8 4 8" />
          <circle cx="22" cy="22" r="7" fill="#2EB8FF" style={{ filter: "drop-shadow(0 0 6px #2EB8FF)" }} />
        </svg>
        <span><b>SECOND BRAIN</b><small>COMMAND CENTER</small></span>
      </Link>
      {nav.map((n) => {
        const active = n.href === "/" ? path === "/" : path.startsWith(n.href.replace(/\/$/, ""));
        const show = typeof n.badge === "number" && (n.badge > 0 || !n.warn);
        return (
          <Link key={n.href} className="nav-a" href={n.href} aria-current={active ? "page" : undefined} onClick={onNavigate}>
            <Icon d={n.icon} size={19} />{n.label}
            {show && <span className={`bd${n.warn ? " w" : ""}`}>{n.badge}<span className="sr-only"> {n.badgeLabel}</span></span>}
          </Link>
        );
      })}
      <button className="hud-btn pri capture-btn" onClick={() => { onNavigate(); setCaptureOpen(true); }} aria-keyshortcuts="c" title="Capture a note (C)">
        <Icon d={ICON.plus} size={16} />Capture a note
      </button>
      <div className="voice">
        <div className="micro">Brain status</div>
        <div className="vwave" aria-hidden>{EQ.map((s, i) => <span key={i} style={s} />)}</div>
        <span className={`vstat${status.level === "ok" ? " ok" : ""}`} title={status.tip || undefined}>{status.short}</span>
        <Link className="mic" href="/ask/" onClick={onNavigate} aria-label="Ask your brain"><Icon d={ICON.mic} size={30} /></Link>
        <span className="small muted">Tap to ask</span>
      </div>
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
  const status = useSystemStatus();
  const attention = useAttentionCount();
  const owner = useOwner();
  const f = (o: Intl.DateTimeFormatOptions) => (now ? new Intl.DateTimeFormat("en-GB", { timeZone: TZ, ...o }).format(now) : "");
  return (
    <header className="top">
      <button className="ibtn menu-btn" onClick={onMenu} aria-label="Open navigation"><Icon d={ICON.menu} /></button>
      <Link className={`chipst${status.level === "ok" ? " ok" : ""}`} href="/logs/" title={status.tip || "System log"} aria-label={`System status: ${status.label}. Open the system log.`}>
        <span className="dotw" style={{ "--c": status.level === "ok" ? "var(--ok)" : status.level === "offline" ? "var(--dim)" : "var(--warn)" } as CSSProperties} />
        System status · {status.label}
      </Link>
      <div className="clock" aria-label="Belgrade time">
        <small suppressHydrationWarning>{f({ weekday: "long", day: "numeric", month: "long", year: "numeric" })} · Belgrade</small>
        <b suppressHydrationWarning>{f({ hour: "2-digit", minute: "2-digit", second: "2-digit" }) || "--:--:--"}</b>
      </div>
      <GlobalSearch />
      <Link className="ibtn" href="/calls/#attention" aria-label={`${attention ?? 0} notes need attention`}>
        <Icon d={ICON.bell} />{!!attention && <span className="n" aria-hidden>{attention}</span>}
      </Link>
      <button className="op" onClick={() => void sb().auth.signOut()} title={owner?.email ? `Signed in as ${owner.email}` : undefined} aria-label={`${owner?.name ?? "Owner"}: sign out`}>
        <span className="who"><b>{owner?.name ?? "…"}</b><small>Owner · sign out</small></span>
        <span className="av"><Icon d={ICON.user} /></span>
      </button>
    </header>
  );
}

/** Signed-in frame for every page: sidebar (nav, capture, brain status) + top bar (status, clock, search, owner). */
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
