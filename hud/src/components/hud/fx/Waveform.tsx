"use client";
import { useEffect, useRef } from "react";

/**
 * 24-bar voice waveform. idle = slow low bars; active (listening / ask in flight) = fast + bright.
 * When an AnalyserNode is given (mic on), bar heights follow the real signal. Only transform/opacity animate.
 */
export function Waveform({ active, analyser }: { active: boolean; analyser?: AnalyserNode | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const state = useRef({ active, analyser });
  useEffect(() => { state.current = { active, analyser }; }, [active, analyser]);

  useEffect(() => {
    const bars = Array.from(ref.current!.children) as HTMLElement[];
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0, t = 0;
    const buf = new Uint8Array(64);
    const frame = () => {
      t++;
      const { active: on, analyser: an } = state.current;
      if (an) an.getByteFrequencyData(buf);
      bars.forEach((b, i) => {
        let h: number;
        if (an) h = 0.08 + (buf[2 + i] / 255) * 0.92;
        else if (on) h = 0.25 + 0.75 * Math.abs(Math.sin(t * 0.21 + i * 0.7) * Math.cos(t * 0.13 + i * 0.3));
        else h = 0.1 + 0.14 * (0.5 + 0.5 * Math.sin(t * 0.03 + i * 0.45));
        b.style.transform = `scaleY(${h.toFixed(3)})`;
        b.style.opacity = on || an ? "1" : "0.55";
      });
      raf = requestAnimationFrame(frame);
    };
    if (reduce) {
      bars.forEach((b, i) => { b.style.transform = `scaleY(${0.15 + 0.1 * (i % 3)})`; b.style.opacity = "0.6"; });
      return;
    }
    const onVis = () => { cancelAnimationFrame(raf); if (!document.hidden) raf = requestAnimationFrame(frame); };
    document.addEventListener("visibilitychange", onVis);
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); document.removeEventListener("visibilitychange", onVis); };
  }, []);

  return (
    <div className="wave" ref={ref} aria-hidden>
      {Array.from({ length: 24 }).map((_, i) => <span key={i} />)}
    </div>
  );
}
