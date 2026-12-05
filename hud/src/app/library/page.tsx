"use client";
import { useState, type FormEvent } from "react";
import { Header } from "@/components/hud/Header";
import { HudPanel } from "@/components/hud/HudPanel";
import { Badge, Drawer, ErrorLine, Loading, PageHead } from "@/components/ui/ui";
import { useBrain } from "@/lib/brain/BrainProvider";
import { invoke, sb } from "@/lib/supabase";
import { must, useLoad } from "@/lib/app/useLoad";
import { fmtDate, friendly } from "@/lib/app/fmt";

type Fw = { id: string; name: string; description: string | null; ai_summary: string | null; use_when: string | null; body: string | null; note_id: string | null; framework_offers: { offer_id: string }[] };
type Of = { id: string; name: string; description: string | null; ai_summary: string | null; price_range: string | null; ideal_client: string | null; deliverables: string[] | null; note_id: string | null };
type Kind = "framework" | "offer";

function useLibrary() {
  return useLoad(async () => {
    const [fw, of, us] = await Promise.all([
      sb().from("frameworks").select("id, name, description, ai_summary, use_when, body, note_id, framework_offers(offer_id)").order("name"),
      sb().from("offers").select("id, name, description, ai_summary, price_range, ideal_client, deliverables, note_id").order("name"),
      sb().from("v_frameworks_library").select("framework_id, usage_count, last_used"),
    ]);
    return {
      frameworks: must(fw) as unknown as Fw[],
      offers: must(of) as unknown as Of[],
      usage: new Map(must(us).map((u) => [u.framework_id, u])),
    };
  }, []);
}

function AiSummary({ text }: { text: string | null }) {
  return text ? <span className="excerpt"><Badge>AI summary</Badge> {text}</span> : <span className="muted small">AI summary pending: needs Anthropic credits</span>;
}

export default function LibraryPage() {
  const lib = useLibrary();
  const { openNote, pushToast, dataChanged } = useBrain();
  const [edit, setEdit] = useState<{ kind: Kind; item: Fw | Of | null } | null>(null);
  const offerName = (id: string) => lib.data?.offers.find((o) => o.id === id)?.name;

  return (
    <>
      <Header />
      <main className="page">
        <PageHead kicker="KNOWLEDGE" title="Library">
          <button className="hud-btn" onClick={() => setEdit({ kind: "offer", item: null })}>+ ADD OFFER</button>
          <button className="hud-btn on" onClick={() => setEdit({ kind: "framework", item: null })}>+ ADD FRAMEWORK</button>
        </PageHead>
        <ErrorLine>{lib.error}</ErrorLine>
        {lib.loading && <Loading />}
        {lib.data && (
          <div className="two-col">
            <HudPanel title="FRAMEWORKS" readout={`${lib.data.frameworks.length}`}>
              {lib.data.frameworks.length === 0 && <p className="empty">No frameworks yet. Use “+ Add framework”.</p>}
              <div className="list">
                {lib.data.frameworks.map((f) => {
                  const u = lib.data!.usage.get(f.id);
                  return (
                    <div key={f.id} className="row-item">
                      <button className="title" onClick={() => f.note_id && openNote(f.note_id)}>{f.name}</button>
                      <span className="meta"><span>used {u?.usage_count ?? 0}×</span>{u?.last_used && <span>last {fmtDate(u.last_used)}</span>}
                        {f.framework_offers.map((x) => <Badge key={x.offer_id}>{offerName(x.offer_id)}</Badge>)}</span>
                      {f.description && <span className="excerpt clamp">{f.description}</span>}
                      <AiSummary text={f.ai_summary} />
                      <span className="actions"><button className="hud-btn" onClick={() => setEdit({ kind: "framework", item: f })}>EDIT</button></span>
                    </div>
                  );
                })}
              </div>
            </HudPanel>
            <HudPanel title="OFFERS" readout={`${lib.data.offers.length}`}>
              {lib.data.offers.length === 0 && <p className="empty">No offers yet. Use “+ Add offer”.</p>}
              <div className="list">
                {lib.data.offers.map((o) => (
                  <div key={o.id} className="row-item">
                    <button className="title" onClick={() => o.note_id && openNote(o.note_id)}>{o.name}</button>
                    <span className="meta">{o.price_range && <Badge kind="neutral">{o.price_range}</Badge>}</span>
                    {o.description && <span className="excerpt clamp">{o.description}</span>}
                    <AiSummary text={o.ai_summary} />
                    <span className="actions"><button className="hud-btn" onClick={() => setEdit({ kind: "offer", item: o })}>EDIT</button></span>
                  </div>
                ))}
              </div>
            </HudPanel>
          </div>
        )}
      </main>
      <Drawer open={!!edit} onClose={() => setEdit(null)} title={edit ? `${edit.item ? "EDIT" : "ADD"} ${edit.kind.toUpperCase()}` : ""}>
        {edit && lib.data && (
          <LibraryForm kind={edit.kind} item={edit.item} offers={lib.data.offers}
            onDone={(m) => { setEdit(null); pushToast({ level: "info", title: m }); dataChanged(); }} />
        )}
      </Drawer>
    </>
  );
}

/**
 * Add/edit goes through ingest (secret scan, chunks, embeddings). Edits re-ingest with the item's existing
 * origin + external_id so the same note/row is updated in place. Same body as the classic app.
 */
function LibraryForm({ kind, item, offers, onDone }: { kind: Kind; item: Fw | Of | null; offers: Of[]; onDone: (m: string) => void }) {
  const isFw = kind === "framework";
  const fw = isFw ? (item as Fw | null) : null;
  const of = !isFw ? (item as Of | null) : null;
  const [v, setV] = useState({
    name: item?.name ?? "", desc: item?.description ?? "",
    use: fw?.use_when ?? "", body: fw?.body ?? "",
    price: of?.price_range ?? "", ideal: of?.ideal_client ?? "", deliv: (of?.deliverables ?? []).join("\n"),
  });
  const [linked, setLinked] = useState<Set<string>>(new Set((fw?.framework_offers ?? []).map((x) => x.offer_id)));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg("Saving…");
    const name = v.name.trim();
    const library = isFw
      ? { name, description: v.desc.trim(), use_when: v.use.trim(), body: v.body.trim() }
      : { name, description: v.desc.trim(), price_range: v.price.trim(), ideal_client: v.ideal.trim(), deliverables: v.deliv.split("\n").map((s) => s.trim()).filter(Boolean) };
    const content = isFw
      ? [name, library.description, v.use.trim() && `Use when: ${v.use.trim()}`, v.body.trim()].filter(Boolean).join("\n\n")
      : [name, library.description, v.price.trim() && `Price range: ${v.price.trim()}`, v.ideal.trim() && `Ideal client: ${v.ideal.trim()}`,
        (library as { deliverables: string[] }).deliverables.length && `Deliverables:\n${(library as { deliverables: string[] }).deliverables.map((d) => `- ${d}`).join("\n")}`].filter(Boolean).join("\n\n");
    try {
      let origin = "manual", external_id = `ui-${kind}-${crypto.randomUUID()}`;
      if (item?.note_id) {
        const n = must(await sb().from("notes").select("sources(origin, external_id)").eq("id", item.note_id).single()) as unknown as { sources: { origin: string; external_id: string | null } | null };
        if (n.sources?.external_id) ({ origin, external_id } = n.sources as { origin: string; external_id: string });
      }
      const r = await invoke<{ status?: string; note_id?: string }>("ingest", { type: kind, origin, external_id, title: name, content, library });
      if (!r.ok) throw new Error(friendly(r.message));
      if (isFw && r.data.note_id) {
        const fwRow = must(await sb().from("frameworks").select("id").eq("note_id", r.data.note_id).single());
        const have = new Set(must(await sb().from("framework_offers").select("offer_id").eq("framework_id", fwRow.id)).map((x) => x.offer_id));
        const add = [...linked].filter((x) => !have.has(x)).map((offer_id) => ({ framework_id: fwRow.id, offer_id }));
        const remove = [...have].filter((x) => !linked.has(x));
        if (add.length) must(await sb().from("framework_offers").insert(add));
        if (remove.length) must(await sb().from("framework_offers").delete().eq("framework_id", fwRow.id).in("offer_id", remove));
      }
      onDone(r.data.status === "duplicate" ? "No changes to save" : `${isFw ? "Framework" : "Offer"} saved`);
    } catch (err) {
      setBusy(false);
      setMsg(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <form className="stack form" onSubmit={submit}>
      <label className="field"><span className="micro">Name</span><input required maxLength={200} value={v.name} onChange={set("name")} /></label>
      <label className="field"><span className="micro">Description</span><textarea required rows={4} value={v.desc} onChange={set("desc")} /></label>
      {isFw ? (
        <>
          <label className="field"><span className="micro">Use when</span><textarea rows={2} value={v.use} onChange={set("use")} /></label>
          <label className="field"><span className="micro">Steps / body</span><textarea rows={8} value={v.body} onChange={set("body")} /></label>
          <fieldset className="multi"><legend className="micro">Linked offers</legend>
            {offers.length === 0 ? <span className="muted small">No offers yet.</span> : offers.map((o) => (
              <label key={o.id} className="inline check"><input type="checkbox" className="chk" checked={linked.has(o.id)}
                onChange={(e) => setLinked((s) => { const n = new Set(s); if (e.target.checked) n.add(o.id); else n.delete(o.id); return n; })} /> {o.name}</label>
            ))}
          </fieldset>
        </>
      ) : (
        <>
          <label className="field"><span className="micro">Price range</span><input value={v.price} onChange={set("price")} placeholder="e.g. €5–10k" /></label>
          <label className="field"><span className="micro">Ideal client</span><textarea rows={2} value={v.ideal} onChange={set("ideal")} /></label>
          <label className="field"><span className="micro">Deliverables (one per line)</span><textarea rows={4} value={v.deliv} onChange={set("deliv")} /></label>
        </>
      )}
      <p className="muted small">Saved through ingest: secrets are redacted and the item becomes searchable.</p>
      <div className="frow"><button className="hud-btn on" disabled={busy}>SAVE</button>{msg && <span className={busy ? "muted" : "c-err"}>{msg}</span>}</div>
    </form>
  );
}
