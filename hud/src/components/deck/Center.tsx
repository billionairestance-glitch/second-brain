"use client";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { takeHandOff } from "@/lib/app/handoff";
import { useBrain } from "@/lib/brain/BrainProvider";
import { OWNER_NAME, useNextCall, usePeople } from "@/lib/brain/hooks";
import { runAsk, runSearch, type AskOutcome, type Citation } from "@/lib/brain/ask";
import type { MapView } from "../cosmos/layout";
import { Icon } from "../hud/Header";
import { HudPanel } from "../hud/HudPanel";
import { Waveform } from "../hud/fx/Waveform";
import { useTypewriter } from "../hud/fx/text";

/** Deck greeting: name and what the map shows. */
export function Greeting({ view }: { view: MapView }) {
  return (
    <section className="hello">
      <h1>Welcome back, {OWNER_NAME}</h1>
      <p className="sub">{view === "planetary" ? "Each disc is a note. Drag to spin, click a group to zoom." : "Each star is a note. Drag to turn, click a group to zoom."}</p>
    </section>
  );
}

type SR = { start(): void; stop(): void; abort(): void; lang: string; interimResults: boolean; continuous: boolean; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null };

const MIC = "M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3";
const SEND = "M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z";
const SPARK = "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z";

/** Ask box: input, mic, response; Enter asks. On the Ask page also the waveform and suggestions (`composer` is the Deck's compact form). */
export function Command({ composer = false }: { composer?: boolean }) {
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
    const id = setTimeout(() => {
      setMicOk(!!(w.SpeechRecognition || w.webkitSpeechRecognition));
      if (!composer) setQ((x) => x || (takeHandOff("ask") ?? "")); // a question drafted on another page
    }, 0);
    return () => clearTimeout(id);
  }, [composer]);

  const suggestions = useMemo(() => {
    if (!snap) return [];
    const s: string[] = [];
    const recentClient = snap.notes.find((n) => n.client_id)?.client_id;
    const target = next?.title ?? snap.clients.find((c) => c.id === recentClient)?.name ?? snap.clients[0]?.name;
    if (target) s.push(`What's open with ${target}?`);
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
      {!composer && <Waveform active={busy || listening} analyser={analyser} />}
      <form className={`composer${busy ? " busy" : ""}`} onSubmit={(e: FormEvent) => { e.preventDefault(); void ask(q); }} role="search">
        <Icon d={SPARK} size={16} />
        <label className="sr-only" htmlFor="cmd-q">Ask your Second Brain</label>
        <input id="cmd-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask your brain…" autoComplete="off" minLength={3} />
        {micOk && (
          <button type="button" onClick={() => void toggleMic()} aria-label={listening ? "Stop voice input" : "Start voice input"} aria-pressed={listening}><Icon d={MIC} size={17} /></button>
        )}
        <button className="send" aria-label="Ask" disabled={busy || q.trim().length < 3}><Icon d={SEND} size={16} /></button>
      </form>
      {!composer && suggestions.length > 0 && (
        <div className="chips">
          {suggestions.map((s) => (
            <button key={s} className="hud-btn hud-chip" onClick={() => { setQ(s); void ask(s); }}>{s}</button>
          ))}
        </div>
      )}
      {busy && <p className="micro" aria-live="polite">Searching your notes…</p>}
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
    <HudPanel className="resp" title={out.kind === "search" ? "Search results" : "Answer"} readout={out.kind === "answer" ? out.model ?? "" : undefined}>
      <p className="micro" style={{ margin: "0 0 8px" }}>› {out.question}</p>
      {out.kind === "answer" && (
        <>
          <AnswerText text={out.answer} citations={out.citations} />
          {out.citations.length > 0 && <SourceCards items={out.citations.map((c) => ({ ...c }))} />}
        </>
      )}
      {out.kind === "offline" && (
        <>
          <div className="alert" role="alert">● AI CORE OFFLINE · {out.reason.toUpperCase().replace(/_/g, " ")}</div>
          <p className="muted" style={{ marginTop: 0 }}>The AI is unavailable, so no answer was written. These are the notes it would have used:</p>
          {out.sources.length ? <SourceCards items={out.sources} /> : <p className="empty">No matching sources</p>}
          <div style={{ marginTop: 12 }}><button className="hud-btn pri" onClick={onSearch}>Search instead</button></div>
        </>
      )}
      {out.kind === "search" && (
        out.results.length ? <SourceCards items={out.results.map((r) => ({ note_id: r.note_id, title: r.title, date: r.date, source_type: r.source_type, excerpt: r.excerpts?.[0] }))} /> : <p className="empty">No matches</p>
      )}
      {out.kind === "error" && (
        <>
          <div className="alert warn" role="alert">● REQUEST FAILED · {out.message}</div>
          <button className="hud-btn" onClick={onSearch}>Search instead</button>
        </>
      )}
    </HudPanel>
  );
}
