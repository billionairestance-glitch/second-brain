"use client";
import { useEffect, useState } from "react";
import { useBrain } from "@/lib/brain/BrainProvider";
import { useClients } from "@/lib/app/data";
import { CaptureForm, emptyDraft } from "../calls/CaptureForm";
import { Drawer } from "../ui/ui";

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
};

/**
 * The Capture drawer, mounted once for the whole app. The draft lives here, so closing the drawer or a failed
 * save keeps the typed text. On success the form empties, the drawer says so, and the pages reload their data.
 */
export function CaptureDrawer() {
  const { captureOpen, setCaptureOpen, dataChanged } = useBrain();
  const [draft, setDraft] = useState(() => emptyDraft());
  const [saved, setSaved] = useState<{ text: string; client: boolean } | null>(null);
  const clients = useClients();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "c" || e.metaKey || e.ctrlKey || e.altKey || e.repeat || typing(e.target)) return;
      if (document.querySelector(".overlay")) return; // another drawer is open
      e.preventDefault();
      setCaptureOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setCaptureOpen]);

  return (
    <Drawer open={captureOpen} onClose={() => { setCaptureOpen(false); setSaved(null); }} title="Capture a note" className="capture-sheet">
      <div className="pg">
        <p className="ps cap-sub">Drop in anything: a transcript, a quick thought, a link. Secrets like API keys are removed before saving.</p>
        <CaptureForm clients={clients.data ?? []} draft={draft} setDraft={setDraft} saved={saved}
          onSaved={(m) => { setSaved(m); if (m) { setDraft(emptyDraft(draft.mode)); dataChanged(); } }} />
      </div>
    </Drawer>
  );
}
