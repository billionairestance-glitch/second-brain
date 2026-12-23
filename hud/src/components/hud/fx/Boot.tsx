"use client";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

const KEY = "hud-booted";

/** First load per session: veil fades, rings draw on, panels flicker in (CSS, .booting). Skippable on any key/click.
 *  Never on the Deck: the veil would hide the map's own intro. */
export function Boot({ children }: { children: ReactNode }) {
  const [booting, setBooting] = useState(false);
  const onDeck = usePathname() === "/";
  useEffect(() => {
    if (sessionStorage.getItem(KEY)) return;
    sessionStorage.setItem(KEY, "1");
    if (onDeck) return;
    const start = setTimeout(() => setBooting(true), 0);
    const end = setTimeout(() => setBooting(false), 1700);
    const skip = () => setBooting(false);
    window.addEventListener("keydown", skip, { once: true });
    window.addEventListener("pointerdown", skip, { once: true });
    return () => {
      clearTimeout(start);
      clearTimeout(end);
      window.removeEventListener("keydown", skip);
      window.removeEventListener("pointerdown", skip);
    };
    // first page of the session only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className={booting ? "booting" : undefined}>
      {booting && <div className="boot-veil" aria-hidden />}
      {children}
    </div>
  );
}
