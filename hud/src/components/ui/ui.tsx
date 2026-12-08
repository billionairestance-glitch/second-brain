"use client";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { HudPanel } from "../hud/HudPanel";
import { safeUrl } from "@/lib/app/fmt";

/** Right-side drawer. Esc or a click on the backdrop closes it; focus moves into it and back on close. */
export function Drawer({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    if (!open) return;
    const onClose = () => closeRef.current();
    const prev = document.activeElement as HTMLElement | null;
    const id = setTimeout(() => {
      const first = ref.current?.closest(".sheet")?.querySelector<HTMLElement>("input, textarea, select");
      (first ?? ref.current)?.focus();
    }, 0);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => { clearTimeout(id); window.removeEventListener("keydown", onKey); prev?.focus?.(); };
  }, [open]);
  if (!open) return null;
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : "Panel"} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <HudPanel className={`sheet${wide ? " wide" : ""}`} as="aside" title={title} readout={
        <button ref={ref} className="hud-btn" onClick={onClose} aria-label="Close (Esc)">✕ CLOSE</button>
      }>
        {children}
      </HudPanel>
    </div>
  );
}

export function Badge({ children, kind = "" }: { children: ReactNode; kind?: "" | "warn" | "bad" | "ok" | "neutral" }) {
  if (children == null || children === false || children === "") return null;
  return <span className={`badge ${kind}`}>{children}</span>;
}

export function ExtLink({ url, children = "Open source ↗" }: { url: string | null | undefined; children?: ReactNode }) {
  const u = safeUrl(url);
  return u ? <a href={u} target="_blank" rel="noopener noreferrer" className="ext">{children}</a> : null;
}

/** Segmented control (radio group semantics). */
export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, t]) => (
        <button key={v} type="button" role="radio" aria-checked={v === value} className={v === value ? "on" : ""} onClick={() => onChange(v)}>{t}</button>
      ))}
    </div>
  );
}

export function Loading({ children = "Loading…" }: { children?: ReactNode }) {
  return <p className="empty" aria-busy="true">{children}</p>;
}

export function ErrorLine({ children }: { children: ReactNode }) {
  return children ? <p className="c-err" role="alert">{children}</p> : null;
}

/** Page header strip under the main header: title + optional actions. */
export function PageHead({ kicker, title, children }: { kicker: string; title: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <div className="micro">{kicker}</div>
        <h2 className="h-display page-title">{title}</h2>
      </div>
      {children && <div className="page-actions">{children}</div>}
    </div>
  );
}

/** Ring orb (sign-in, Ask): four dashed rings at their own speeds around a glowing core. `busy` spins them faster. */
export function Orb({ busy, size = 200, label }: { busy?: boolean; size?: number; label?: string }) {
  const rings: { r: number; d: string; dash: string; w: number; rev?: boolean; o: number }[] = [
    { r: 92, d: "40s", dash: "2 6", w: 1, o: 0.5 },
    { r: 78, d: "14s", dash: "60 14 6 14", w: 2, rev: true, o: 0.9 },
    { r: 62, d: "22s", dash: "4 10", w: 1.5, o: 0.7 },
    { r: 46, d: "10s", dash: "30 10", w: 2.5, rev: true, o: 1 },
  ];
  return (
    <div className={`orb${busy ? " busy" : ""}`} style={{ width: size }} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <svg viewBox="0 0 200 200">
        <defs>
          <radialGradient id="orb-core">
            <stop offset="0" stopColor="#D6EEFF" />
            <stop offset=".45" stopColor="#2EB8FF" />
            <stop offset="1" stopColor="#2EB8FF" stopOpacity="0" />
          </radialGradient>
        </defs>
        {rings.map((g) => (
          <circle key={g.r} className={`ring${g.rev ? " rev" : ""}`} style={{ "--d": g.d } as CSSProperties} cx="100" cy="100" r={g.r}
            fill="none" stroke="#3FC8FF" strokeOpacity={g.o} strokeWidth={g.w} strokeDasharray={g.dash} />
        ))}
        <circle cx="100" cy="100" r="34" fill="url(#orb-core)" opacity=".85" />
        <circle cx="100" cy="100" r="12" fill="#D6EEFF" style={{ filter: "drop-shadow(0 0 10px #2EB8FF)" }} />
      </svg>
    </div>
  );
}
