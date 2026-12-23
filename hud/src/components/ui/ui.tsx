"use client";
import { createPortal } from "react-dom";
import { useEffect, useRef, type ReactNode } from "react";
import { HudPanel } from "../hud/HudPanel";
import { initials, safeUrl } from "@/lib/app/fmt";

/** Right-side drawer. Esc or a click on the backdrop closes it; focus moves into it and back on close. */
export function Drawer({ open, onClose, title, children, wide, className = "" }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean; className?: string }) {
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
  // on <body>: cards on the Deck are animated, and a transformed ancestor would trap a fixed drawer inside the card
  return createPortal(
    <div className="overlay" role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : "Panel"} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <HudPanel className={`sheet${wide ? " wide" : ""} ${className}`} as="aside" title={title} readout={
        <button ref={ref} className="hud-btn" onClick={onClose} aria-label="Close (Esc)">✕ Close</button>
      }>
        {children}
      </HudPanel>
    </div>,
    document.body,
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
export function Seg<T extends string>({ value, options, onChange, label, sm }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string; sm?: boolean }) {
  return (
    <div className={`seg${sm ? " sm" : ""}`} role="radiogroup" aria-label={label}>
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

/** Page header: title, one line about what is on the page, actions on the right. */
export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="ph rise">
      <div>
        <h1 className="pt">{title}</h1>
        {sub && <p className="ps">{sub}</p>}
      </div>
      {children && <div className="acts">{children}</div>}
    </header>
  );
}

/** Person or client initials in a circle. */
export function Avatar({ name, lg }: { name: string; lg?: boolean }) {
  return <span className={`av${lg ? " lg" : ""}`} aria-hidden>{initials(name)}</span>;
}
