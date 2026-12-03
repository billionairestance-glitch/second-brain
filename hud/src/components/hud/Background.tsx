"use client";
import { useEffect, useRef } from "react";

/** Hex grid + vignette + scanline. The grid shifts a few px against the pointer (parallax), skipped with reduced motion. */
export function Background() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const dx = (e.clientX / window.innerWidth - 0.5) * -8;
        const dy = (e.clientY / window.innerHeight - 0.5) * -8;
        if (ref.current) ref.current.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      });
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
    };
  }, []);
  return (
    <>
      <div className="hud-bg" ref={ref} aria-hidden>
        <svg xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern id="hex" width="34" height="58.9" patternUnits="userSpaceOnUse">
              <path
                d="M17 0 L34 9.8 L34 29.45 L17 39.25 L0 29.45 L0 9.8 Z M17 39.25 L17 58.9"
                fill="none"
                stroke="#3FD8FF"
                strokeOpacity="0.06"
                strokeWidth="1"
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#hex)" />
        </svg>
      </div>
      <div className="hud-vignette" aria-hidden />
      <div className="scanline" aria-hidden />
    </>
  );
}
