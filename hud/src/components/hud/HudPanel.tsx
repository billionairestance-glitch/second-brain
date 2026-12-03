import type { CSSProperties, ReactNode } from "react";

export function HudPanel({
  title,
  readout,
  children,
  className = "",
  style,
  as: Tag = "section",
  index,
}: {
  title?: ReactNode;
  readout?: ReactNode;
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  as?: "section" | "div" | "aside";
  /** stagger index for the boot flicker */
  index?: number;
}) {
  const s = index !== undefined ? ({ ...style, "--i": index } as CSSProperties) : style;
  return (
    <Tag className={`hud-panel ${className}`} style={s} aria-label={typeof title === "string" ? title : undefined}>
      {(title || readout) && (
        <div className="hud-panel-head">
          <span className="micro">{title}</span>
          {readout !== undefined && <span className="readout">{readout}</span>}
        </div>
      )}
      {children}
    </Tag>
  );
}

export function StatusDot({ level, blink }: { level: "ok" | "warn" | "error" | "offline"; blink?: boolean }) {
  const c = level === "error" ? "var(--err)" : level === "warn" ? "var(--warn)" : level === "offline" ? "var(--dim)" : "var(--ok)";
  return <span className={`dot${blink ? " blink" : ""}`} style={{ "--c": c } as CSSProperties} aria-hidden />;
}

export function levelColor(level: string | null | undefined) {
  return level === "error" ? "var(--err)" : level === "warn" ? "var(--warn)" : "var(--ok)";
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
