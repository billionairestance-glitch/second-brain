"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { CSSProperties } from "react";
import { useBrain } from "@/lib/brain/BrainProvider";
import { levelColor } from "./HudPanel";

export function Toasts() {
  const { toasts, dismissToast } = useBrain();
  const reduce = useReducedMotion();
  return (
    <div className="toasts" role="status" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout={!reduce}
            initial={reduce ? { opacity: 0 } : { opacity: 0, x: 40 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, x: 40 }}
            transition={{ duration: 0.25 }}
            className="hud-panel toast"
            style={{ "--c": levelColor(t.level) } as CSSProperties}
          >
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <span className="ev-name">{t.title.toUpperCase()}</span>
              <button className="link" onClick={() => dismissToast(t.id)} aria-label="Dismiss notification" style={{ background: "none", border: 0, color: "var(--muted)", cursor: "pointer" }}>
                ✕
              </button>
            </div>
            {t.body && <div className="muted" style={{ fontSize: 14, marginTop: 4 }}>{t.body}</div>}
            {t.action && <button type="button" className="hud-btn toast-go" onClick={() => { t.action!.run(); dismissToast(t.id); }}>{t.action.label}</button>}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
