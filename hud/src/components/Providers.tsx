"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { sb } from "@/lib/supabase";
import { BrainProvider } from "@/lib/brain/BrainProvider";
import { Toasts } from "./hud/Toasts";
import { NoteSheet } from "./hud/NoteSheet";
import { CaptureDrawer } from "./hud/Capture";
import { Boot } from "./hud/fx/Boot";
import { AppShell } from "./hud/Header";

/** Auth gate: signed out → /login/. Signed in → BrainProvider (owner-scoped data via RLS). */
export function Providers({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"checking" | "in" | "out">("checking");
  const path = usePathname();
  const router = useRouter();
  const onLogin = path?.startsWith("/login");

  useEffect(() => {
    const db = sb();
    let alive = true;
    db.auth.getSession().then(({ data }) => alive && setState(data.session ? "in" : "out"));
    const { data: sub } = db.auth.onAuthStateChange((_e, session) => setState(session ? "in" : "out"));
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (state === "out" && !onLogin) router.replace("/login/");
    if (state === "in" && onLogin) router.replace("/");
  }, [state, onLogin, router]);

  if (onLogin) return <div className="hud-root">{children}</div>;
  if (state !== "in")
    return (
      <div className="hud-root login" aria-busy="true">
        <p className="micro">{state === "checking" ? "Authenticating…" : "Redirecting to sign-in…"}</p>
      </div>
    );
  return (
    <BrainProvider>
      <Boot>
        <div className="hud-root"><AppShell>{children}</AppShell></div>
      </Boot>
      <Toasts />
      <NoteSheet />
      <CaptureDrawer />
    </BrainProvider>
  );
}
