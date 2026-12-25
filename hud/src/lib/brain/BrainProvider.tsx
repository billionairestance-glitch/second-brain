"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { sb } from "../supabase";
import { loadSnapshot, type LogRow, type Snapshot } from "./snapshot";

export type Toast = { id: string; level: string; title: string; body?: string; /** a button on the toast */ action?: { label: string; run: () => void } };

type Ctx = {
  snap: Snapshot | null;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
  /** live ingest_log rows (newest first), initial 20 from the snapshot + Realtime INSERTs */
  events: LogRow[];
  freshIds: Set<string>;
  /** bump → ParticleCore shockwave */
  pulseKey: number;
  /** bump → packet burst on a hub→core edge */
  burstKey: number;
  realtime: "connecting" | "live" | "offline";
  toasts: Toast[];
  pushToast: (t: Omit<Toast, "id">) => void;
  dismissToast: (id: string) => void;
  noteId: string | null;
  openNote: (id: string | null) => void;
  /** ask in flight → waveform fast, rings 2× */
  busy: boolean;
  setBusy: (b: boolean) => void;
  /** note ids cited by the last answer (flash on the map) */
  cited: string[];
  setCited: (ids: string[]) => void;
  /** bumps whenever the user changes data (capture, edits): pages with their own queries reload on it */
  version: number;
  /** refetch the snapshot and bump `version` */
  dataChanged: () => void;
  captureOpen: boolean;
  setCaptureOpen: (open: boolean) => void;
};

const BrainCtx = createContext<Ctx | null>(null);

export function useBrain() {
  const c = useContext(BrainCtx);
  if (!c) throw new Error("useBrain outside BrainProvider");
  return c;
}

const PULSE_EVENTS = /^(ingested|embedding_)/;

export function BrainProvider({ children }: { children: ReactNode }) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<LogRow[]>([]);
  const [freshIds, setFreshIds] = useState<Set<string>>(new Set());
  const [pulseKey, setPulse] = useState(0);
  const [burstKey, setBurst] = useState(0);
  const [realtime, setRealtime] = useState<Ctx["realtime"]>("connecting");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [noteId, openNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cited, setCited] = useState<string[]>([]);
  const [version, setVersion] = useState(0);
  const [captureOpen, setCaptureOpen] = useState(false);
  const refetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refetch = useCallback(async () => {
    try {
      const s = await loadSnapshot();
      setSnap(s);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  const softRefetch = useCallback(() => {
    if (refetchTimer.current) clearTimeout(refetchTimer.current);
    refetchTimer.current = setTimeout(() => void refetch(), 600);
  }, [refetch]);

  const dataChanged = useCallback(() => {
    setVersion((v) => v + 1);
    void refetch();
  }, [refetch]);

  const dismissToast = useCallback((id: string) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const pushToast = useCallback(
    (t: Omit<Toast, "id">) => {
      const id = Math.random().toString(36).slice(2);
      setToasts((x) => [{ ...t, id }, ...x].slice(0, 4));
      setTimeout(() => dismissToast(id), 6000);
    },
    [dismissToast],
  );

  useEffect(() => {
    // initial load: async callback, state is set after the await
    const id = setTimeout(() => void refetch(), 0);
    return () => clearTimeout(id);
  }, [refetch]);

  // Realtime: ingest_log INSERTs + task changes (RLS still applies to what we receive).
  useEffect(() => {
    const db = sb();
    const ch = db
      .channel("hud-live")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "ingest_log" }, (p) => {
        const row = p.new as LogRow;
        setLive((l) => [row, ...l.filter((x) => x.id !== row.id)].slice(0, 50));
        setFreshIds((s) => new Set(s).add(row.id));
        setTimeout(() => setFreshIds((s) => { const n = new Set(s); n.delete(row.id); return n; }), 2000);
        const d = (row.details ?? {}) as Record<string, unknown>;
        const body = (d.reason ?? d.error ?? d.title ?? "") as string;
        pushToast({ level: row.level, title: row.event, body: String(body).slice(0, 140) });
        if (PULSE_EVENTS.test(row.event)) {
          setPulse((k) => k + 1);
          setBurst((k) => k + 1);
        }
        softRefetch();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "tasks" }, () => softRefetch())
      .subscribe((status) => setRealtime(status === "SUBSCRIBED" ? "live" : status === "CLOSED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT" ? "offline" : "connecting"));
    return () => {
      void db.removeChannel(ch);
    };
  }, [pushToast, softRefetch]);

  const events = useMemo(() => {
    const seen = new Set<string>();
    return [...live, ...(snap?.logs ?? [])].filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true))).slice(0, 20);
  }, [live, snap]);

  const value: Ctx = {
    snap, loading, error, refetch, events, freshIds, pulseKey, burstKey, realtime,
    toasts, pushToast, dismissToast, noteId, openNote, busy, setBusy, cited, setCited,
    version, dataChanged, captureOpen, setCaptureOpen,
  };
  return <BrainCtx.Provider value={value}>{children}</BrainCtx.Provider>;
}
