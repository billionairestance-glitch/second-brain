"use client";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useBrain } from "@/lib/brain/BrainProvider";
import { localDay, TZ, useCounts, useMyActions, useNextCall, usePeople, useSubsystems } from "@/lib/brain/hooks";
import { runAsk, runSearch, type AskOutcome, type Citation } from "@/lib/brain/ask";
import { HudPanel } from "../hud/HudPanel";
import { ReactorRings } from "../hud/fx/ReactorRings";
import { ParticleCore } from "../hud/fx/ParticleCore";
import { Waveform } from "../hud/fx/Waveform";
import { CountUp, useScramble, useTypewriter } from "../hud/fx/text";
import { useSize } from "../hud/useSize";

export function Orb() {
  const c = useCounts();
  const { pulseKey, busy } = useBrain();
  const [ref, size] = useSize<HTMLDivElement>();
  const core = Math.max(120, Math.round(size.w * 0.86));
  return (
    <div className={`orb${busy ? " busy" : ""}`} ref={ref} role="img" aria-label={c ? `Memory core: ${c.chunks} chunks, ${c.embedded} embedded` : "Memory core loading"}>
      <ReactorRings />
      {size.w > 0 && <ParticleCore count={c?.chunks ?? 0} size={core} pulseKey={pulseKey} speed={busy ? 2 : 1} />}
      <div className="orb-label">
        <div className="h-display" style={{ fontSize: 22, fontWeight: 900 }}>{c ? <CountUp value={c.chunks} /> : "—"}</div>
        <div className="micro">MEMORY CHUNKS</div>
      </div>
    </div>
  );
}

function greetingWord() {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hour12: false }).format(new Date()));
  return h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export function Greeting() {
  const [word, setWord] = useState("Hello");
  useEffect(() => {
    const id = setTimeout(() => setWord(greetingWord()), 0);
    return () => clearTimeout(id);
  }, []);
  const text = useScramble(`${word}, Billy.`);
  const { items } = useMyActions();
  const next = useNextCall();
  const subs = useSubsystems();
  const { snap } = useBrain();
  const today = localDay();
  const open = items.filter((i) => !i.done);
  const due = open.filter((i) => i.due && i.due <= today).length;
  const degraded = subs.filter((s) => s.status === "warn" || s.status === "error").length;
  const parts: ReactNode[] = [];
  if (snap) {
    parts.push(due > 0 ? <><b>{due}</b> action{due === 1 ? "" : "s"} due today or overdue</> : <><b>{open.length}</b> open action{open.length === 1 ? "" : "s"} for you</>);
    if (next) parts.push(<><b>{next.title}</b> is next</>);
    if (degraded) parts.push(<><b>{degraded}</b> subsystem{degraded === 1 ? "" : "s"} degraded</>);
  }
  return (
    <div>
      <h2 className="greet" aria-label={`${word}, Billy.`}>{text}</h2>
      <p className="status-line">{snap ? parts.map((p, i) => <span key={i}>{i > 0 && " · "}{p}</span>) : "Linking memory core…"}</p>
    </div>
  );
}

type SR = { start(): void; stop(): void; abort(): void; lang: string; interimResults: boolean; continuous: boolean; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null };

/** Command input + mic + waveform + suggestions + response. Enter → ask. */
export function Command() {
  const { busy, setBusy, setCited, snap } = useBrain();
  const [q, setQ] = useState("");
  const [out, setOut] = useState<AskOutcome | null>(null);
  const [listening, setListening] = useState(false);
  const [micOk, setMicOk] = useState(false);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const rec = useRef<SR | null>(null);
  const media = useRef<{ stream: MediaStream; ctx: AudioContext } | null>(null);
  const next = useNextCall();
  const people = usePeople();

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
    const id = setTimeout(() => setMicOk(!!(w.SpeechRecognition || w.webkitSpeechRecognition)), 0);
    return () => clearTimeout(id);
  }, []);

  const suggestions = useMemo(() => {
    if (!snap) return [];
    const s: string[] = [];
    const recentClient = snap.notes.find((n) => n.client_id)?.client_id;
    const target = next?.title ?? snap.clients.find((c) => c.id === recentClient)?.name ?? snap.clients[0]?.name;
    if (target) s.push(`Brief me for ${target}`);
    if (people[0]) s.push(`What did ${people[0].name} say in our last call?`);
    if (snap.offers.length) s.push("Which offer fits a one-off client?");
    return s;
  }, [snap, next, people]);

  async function ask(text: string) {
    const t = text.trim();
    if (t.length < 3 || busy) return;
    setBusy(true);
    setOut(null);
    try {
      const r = await runAsk(t);
      setOut(r);
      setCited(r.kind === "answer" ? r.citations.map((c) => c.note_id) : r.kind === "offline" ? r.sources.map((c) => c.note_id) : []);
    } finally {
      setBusy(false);
    }
  }
  async function search(text: string) {
    setBusy(true);
    try {
      const r = await runSearch(text);
      setOut(r);
      setCited(r.kind === "search" ? r.results.map((x) => x.note_id) : []);
    } finally {
      setBusy(false);
    }
  }

  function stopMic() {
    rec.current?.stop();
    media.current?.stream.getTracks().forEach((tr) => tr.stop());
    void media.current?.ctx.close();
    media.current = null;
    setAnalyser(null);
    setListening(false);
  }
  async function toggleMic() {
    if (listening) return stopMic();
    const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = "en-US";
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e) => setQ(Array.from(e.results as ArrayLike<ArrayLike<{ transcript: string }>>).map((x) => x[0].transcript).join(""));
    r.onend = () => stopMic();
    r.onerror = () => stopMic();
    rec.current = r;
    setListening(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 128;
      ctx.createMediaStreamSource(stream).connect(an);
      media.current = { stream, ctx };
      setAnalyser(an);
    } catch {
      /* waveform falls back to the synthetic "active" pattern */
    }
    r.start();
  }

  return (
    <>
      <Waveform active={busy || listening} analyser={analyser} />
      <Greeting />
      <form className="cmd" onSubmit={(e: FormEvent) => { e.preventDefault(); void ask(q); }} role="search">
        <div className={`cmd-wrap${busy ? " loading" : ""}`}>
          <label className="sr-only" htmlFor="cmd-q">Ask your Second Brain</label>
          <input id="cmd-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask your Second Brain…" autoComplete="off" minLength={3} />
        </div>
        {micOk && (
          <button type="button" className={`hud-btn round${listening ? " on" : ""}`} onClick={() => void toggleMic()} aria-label={listening ? "Stop voice input" : "Start voice input"} aria-pressed={listening}>
            🎙
          </button>
        )}
      </form>
      {suggestions.length > 0 && (
        <div className="chips">
          {suggestions.map((s) => (
            <button key={s} className="hud-btn hud-chip" onClick={() => { setQ(s); void ask(s); }}>{s}</button>
          ))}
        </div>
      )}
      {busy && <p className="micro" aria-live="polite">QUERYING MEMORY CORE…</p>}
      {out && <Response out={out} onSearch={() => void search(out.question)} />}
    </>
  );
}

function SourceCards({ items }: { items: { note_id: string; title: string; date: string | null; source_type: string | null; excerpt?: string; ref?: number }[] }) {
  const { openNote } = useBrain();
  return (
    <div className="cards">
      {items.map((c, i) => (
        <button key={`${c.note_id}-${i}`} className="src-card" onClick={() => openNote(c.note_id)}>
          <div className="micro">{c.ref ? `[${c.ref}] · ` : ""}{c.source_type ?? "note"} · {c.date ?? "—"}</div>
          <div className="t">{c.title}</div>
          {c.excerpt && <div className="x">{c.excerpt.slice(0, 160)}{c.excerpt.length > 160 ? "…" : ""}</div>}
        </button>
      ))}
    </div>
  );
}

function AnswerText({ text, citations }: { text: string; citations: Citation[] }) {
  const shown = useTypewriter(text);
  const { openNote } = useBrain();
  const parts = shown.split(/(\[\d+\])/g);
  return (
    <p className="answer">
      {parts.map((p, i) => {
        const m = /^\[(\d+)\]$/.exec(p);
        if (!m) return <span key={i}>{p}</span>;
        const c = citations.find((x) => x.ref === Number(m[1]));
        return c ? (
          <button key={i} className="cite-chip" onClick={() => openNote(c.note_id)} aria-label={`Open source ${c.ref}: ${c.title}`} title={c.title}>{c.ref}</button>
        ) : <span key={i}>{p}</span>;
      })}
    </p>
  );
}

export function Response({ out, onSearch }: { out: AskOutcome; onSearch: () => void }) {
  return (
    <HudPanel className="resp" title={out.kind === "search" ? "SEARCH RESULTS" : "RESPONSE"} readout={out.kind === "answer" ? out.model ?? "" : undefined}>
      <p className="micro" style={{ margin: "0 0 8px", textTransform: "none", letterSpacing: ".08em" }}>› {out.question}</p>
      {out.kind === "answer" && (
        <>
          <AnswerText text={out.answer} citations={out.citations} />
          {out.citations.length > 0 && <SourceCards items={out.citations.map((c) => ({ ...c }))} />}
        </>
      )}
      {out.kind === "offline" && (
        <>
          <div className="alert" role="alert">● AI CORE OFFLINE · {out.reason.toUpperCase().replace(/_/g, " ")}</div>
          <p className="muted" style={{ marginTop: 0 }}>Claude is unavailable, so no answer was written. These are the notes it would have used:</p>
          {out.sources.length ? <SourceCards items={out.sources} /> : <p className="empty">NO MATCHING SOURCES</p>}
          <div style={{ marginTop: 12 }}><button className="hud-btn on" onClick={onSearch}>SEARCH INSTEAD</button></div>
        </>
      )}
      {out.kind === "search" && (
        out.results.length ? <SourceCards items={out.results.map((r) => ({ note_id: r.note_id, title: r.title, date: r.date, source_type: r.source_type, excerpt: r.excerpts?.[0] }))} /> : <p className="empty">NO MATCHES</p>
      )}
      {out.kind === "error" && (
        <>
          <div className="alert warn" role="alert">● REQUEST FAILED · {out.message}</div>
          <button className="hud-btn" onClick={onSearch}>SEARCH INSTEAD</button>
        </>
      )}
    </HudPanel>
  );
}
