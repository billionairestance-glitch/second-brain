"use client";
import { useEffect, useRef, useState } from "react";
import { takeHandOff } from "@/lib/app/handoff";
import { useBrain } from "@/lib/brain/BrainProvider";
import { useDeckGraph } from "@/lib/brain/deck";
import { CosmosMap } from "@/components/cosmos/CosmosMap";
import type { MapView } from "@/components/cosmos/layout";
import { MapList } from "@/components/cosmos/MapList";
import { Command, Greeting } from "@/components/deck/Center";
import { NextCallCard, QuickCommands, TodaysTasks } from "@/components/home/HomeTop";
import { ProjectGantt } from "@/components/home/ProjectGantt";
import { RecentlyAdded } from "@/components/home/RecentlyAdded";
import { SystemPanel } from "@/components/home/SystemPanel";
import { useDeckScroll } from "@/components/home/useDeckScroll";

/** Deck: the knowledge map fills the first screen; the dashboard cards and the ask box rise over it on scroll. */
export default function Home() {
  const { error, refetch } = useBrain();
  const graph = useDeckGraph();
  const [view, setView] = useState<MapView>("galaxy");
  const [sel, setSel] = useState<string | null>(null);
  const deck = useRef<HTMLElement>(null);
  useDeckScroll(deck);
  // "See it on the map" on Calls opens the Deck with that note selected
  useEffect(() => {
    const id = setTimeout(() => { const n = takeHandOff("map"); if (n) setSel(n); }, 0);
    return () => clearTimeout(id);
  }, []);
  return (
    <main className="deck" ref={deck}>
      <div className="gx-bg"><CosmosMap graph={graph} view={view} onView={setView} sel={sel} onSel={setSel} /></div>
      <div className="dk-shade" aria-hidden />
      <Greeting view={view} />
      {error && (
        <div className="alert" role="alert" style={{ position: "relative", zIndex: 1, maxWidth: 560, marginTop: 14 }}>
          Can’t load your data · {error} <button className="hud-btn" onClick={() => void refetch()} style={{ marginLeft: "auto" }}>Retry</button>
        </div>
      )}
      <SystemPanel graph={graph} sel={sel} onSel={setSel} />
      <MapList g={graph} />
      <div className="cgrid">
        <QuickCommands />
        <NextCallCard />
        <TodaysTasks />
        <ProjectGantt />
        <RecentlyAdded />
      </div>
      <div className="dock-c"><Command composer /></div>
    </main>
  );
}
