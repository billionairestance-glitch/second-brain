"use client";
import { Header } from "@/components/hud/Header";
import { PageHead } from "@/components/ui/ui";
import { Command } from "@/components/deck/Center";

/** Ask: cited answers from `ask`; on 503 (AI CORE OFFLINE) it shows the sources it would have used and "Search instead". */
export default function AskPage() {
  return (
    <>
      <Header />
      <main className="page ask-page">
        <PageHead kicker="CLAUDE OVER YOUR NOTES" title="Ask" />
        <div className="home-ask"><Command greeting={false} /></div>
      </main>
    </>
  );
}
