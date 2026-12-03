"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { BASE_PATH, sb } from "@/lib/supabase";
import { TZ, useSubsystems } from "@/lib/brain/hooks";
import { StatusDot } from "./HudPanel";

// One nav for the whole site. Classic-app pages (same sign-in) are deep-linked by hash; the classic header mirrors this list.
const NAV: { label: string; href: string; internal: boolean }[] = [
  { label: "DECK", href: "/", internal: true },
  { label: "HOLO CORE", href: "/core/", internal: true },
  { label: "CALLS", href: "/classic/#calls", internal: false },
  { label: "TASKS", href: "/classic/#tasks", internal: false },
  { label: "CLIENTS", href: "/classic/#clients", internal: false },
  { label: "LIBRARY", href: "/classic/#library", internal: false },
  { label: "ASK", href: "/classic/#ask", internal: false },
  { label: "LOGS", href: "/logs/", internal: true },
];

function useClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 30_000);
    return () => { clearTimeout(first); clearInterval(id); };
  }, []);
  return now;
}

export function Header() {
  const path = usePathname();
  const subs = useSubsystems();
  const now = useClock();
  const degraded = subs.filter((s) => s.status === "warn" || s.status === "error").length;
  const date = now
    ? new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(now).toUpperCase()
    : "";
  return (
    <header className="hud-header">
      <div className="hud-brand">
        <div className="micro">BILLY OS // COMMAND DECK</div>
        <h1>SECOND BRAIN</h1>
      </div>
      <nav className="hud-nav" aria-label="Main">
        {NAV.map((n) => {
          const active = n.internal && (n.href === "/" ? path === "/" : path?.startsWith(n.href.replace(/\/$/, "")));
          return n.internal ? (
            <Link key={n.label} href={n.href} aria-current={active ? "page" : undefined}>{n.label}</Link>
          ) : (
            <a key={n.label} href={`${BASE_PATH}${n.href}`}>{n.label}</a>
          );
        })}
      </nav>
      <div className="hud-status">
        <div className="mono dim" style={{ fontSize: 12 }} suppressHydrationWarning>{date} · BELGRADE</div>
        <div className="sys" style={{ color: subs.length === 0 ? "var(--dim)" : degraded ? "var(--warn)" : "var(--ok)" }}>
          <StatusDot level={subs.length === 0 ? "offline" : degraded ? "warn" : "ok"} blink />
          {subs.length === 0 ? "LINKING…" : degraded ? `${degraded} DEGRADED` : "ALL SYSTEMS ONLINE"}
        </div>
        <button className="link" onClick={() => void sb().auth.signOut()}>SIGN OUT</button>
      </div>
    </header>
  );
}
