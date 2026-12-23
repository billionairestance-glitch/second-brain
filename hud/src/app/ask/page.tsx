"use client";
import { PageHead } from "@/components/ui/ui";
import { CoreOrb } from "@/components/cosmos/CoreOrb";
import { Command } from "@/components/deck/Center";
import { useBrain } from "@/lib/brain/BrainProvider";

/** Ask: cited answers from `ask`; on 503 (AI CORE OFFLINE) it shows the sources it would have used and "Search instead". */
export default function AskPage() {
  const { busy } = useBrain();
  return (
    <main className="page pg ask-page">
      <PageHead title="Ask" sub="Answers from your own notes, with the sources they came from." />
      <CoreOrb busy={busy} label={busy ? "Thinking" : "Ready"} />
      <div className="home-ask"><Command /></div>
    </main>
  );
}
