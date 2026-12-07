"use client";
import { Orb, PageHead } from "@/components/ui/ui";
import { Command } from "@/components/deck/Center";
import { useBrain } from "@/lib/brain/BrainProvider";

/** Ask: cited answers from `ask`; on 503 (AI CORE OFFLINE) it shows the sources it would have used and "Search instead". */
export default function AskPage() {
  const { busy } = useBrain();
  return (
    <main className="page ask-page">
      <PageHead kicker="Claude over your notes" title="Ask" />
      <div className="ask-orb"><Orb busy={busy} size={180} label={busy ? "Thinking" : "Ready"} /></div>
      <div className="home-ask"><Command greeting={false} /></div>
    </main>
  );
}
