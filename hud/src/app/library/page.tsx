"use client";
import Link from "next/link";
import { useState, type CSSProperties, type FormEvent } from "react";
import { Drawer, ErrorLine, Loading, PageHead, Seg } from "@/components/ui/ui";
import { useBrain } from "@/lib/brain/BrainProvider";
import { invoke, sb } from "@/lib/supabase";
import { must, useLoad } from "@/lib/app/useLoad";
import { count, fmtDate, friendly, plain } from "@/lib/app/fmt";
import { handOff } from "@/lib/app/handoff";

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

/** "4,000-6,000 EUR / month (3 months)" → the amount and the rest. */
function priceOf(p: string): [string, string] {
  const m = /^(\D{0,4}\d[\d.,]*\s?[kK]?(?:\s*[-–—]\s*\D{0,2}\d[\d.,]*\s?[kK]?)?)(?=$|[^\d])\s*(.*)$/.exec(p.trim());
  return m ? [m[1].replace(/\s*[-—]\s*/, "–").trim(), m[2].trim()] : [p, ""];
}
type Step = { name: string; text: string };
/** Steps written in a framework's text, such as "Rung 1, the Diagnostic: a two-week audit" or "2. Workshop". Fewer than two = no steps. */
function stepsOf(body: string | null): Step[] {
  const out: Step[] = [];
  for (const line of (body ?? "").split("\n")) {
    const m = /^\s*(?:[-*]\s*)?(?:rung|step|phase|stage|level)?\s*(\d+)\s*[.):,–-]*\s*(?:the\s+)?([^:]{2,60}?)(?::\s*(.*))?\s*$/i.exec(line);
    if (m && Number(m[1]) === out.length + 1) out.push({ name: m[2].replace(/^./, (c) => c.toUpperCase()), text: m[3] ?? "" });
  }
  return out.length >= 2 && out.length <= 6 ? out : [];
}
const sentence = (t: string) => t.replace(/^./, (c) => c.toUpperCase());
const Pending = () => <p className="muted" style={{ marginTop: 10 }}>AI summary pending: written on the next AI run.</p>;

function FrameworkCard({ f, offers, usage, i, onEdit }: { f: Fw; offers: string[]; usage?: { usage_count: number | null; last_used: string | null }; i: number; onEdit: () => void }) {
  const { openNote } = useBrain();
  const steps = stepsOf(f.body).length ? stepsOf(f.body) : stepsOf(f.description);
  const [on, setOn] = useState<number | null>(null);
  const about = plain(f.ai_summary ?? (steps.length ? (f.description ?? "").split(/\n\s*\n/)[0] : f.description ?? ""));
  return (
    <article className="card rise" style={{ "--i": Math.min(i, 8) + 1 } as CSSProperties}>
      <div className="card-h"><span className="chip acc">Framework</span><span className="muted">Used {usage?.usage_count ?? 0}×{usage?.last_used ? ` · last ${fmtDate(usage.last_used)}` : ""}</span></div>
      <button className="h2" onClick={() => f.note_id && openNote(f.note_id)}>{f.name}</button>
      {steps.length > 0 && (
        <div className="ladder" role="group" aria-label="Steps">
          {steps.map((s, k) => (
            <button key={k} className={`rung${on === k ? " on" : ""}`} aria-pressed={on === k} onClick={() => setOn(on === k ? null : k)} title={s.text || undefined}
              style={{ "--i": k, "--h": `${Math.round(60 + (40 * k) / (steps.length - 1))}%` } as CSSProperties}><small>Step {k + 1}</small><b>{s.name}</b></button>
          ))}
        </div>
      )}
      <p className={steps.length ? "muted rung-t" : "muted"} aria-live="polite">{on !== null && steps[on]?.text ? sentence(steps[on].text) : about}</p>
      {!f.ai_summary && <Pending />}
      <div className="kv" style={{ marginBottom: 0 }}>
        {f.use_when && <div><small>Use when</small><b>{f.use_when}</b></div>}
        {offers.length > 0 && <div><small>Linked offers</small><b>{offers.join(", ")}</b></div>}
      </div>
      <div className="acts"><Link className="hud-btn" href="/ask/" onClick={() => handOff("ask", `When should I use the ${f.name}?`)}>Ask about this framework</Link><button className="hud-btn ghost" onClick={onEdit}>Edit</button></div>
    </article>
  );
}

function OfferCard({ o, usedIn, i, onEdit }: { o: Of; usedIn: number; i: number; onEdit: () => void }) {
  const { openNote } = useBrain();
  const [amount, terms] = priceOf(o.price_range ?? "");
  const about = plain(o.ai_summary ?? o.description ?? "");
  return (
    <article className="card rise" style={{ "--i": Math.min(i, 8) + 1 } as CSSProperties}>
      <div className="card-h"><span className="chip acc">Offer</span>{usedIn > 0 && <span className="muted">In {count(usedIn, "framework")}</span>}</div>
      <button className="h2" onClick={() => o.note_id && openNote(o.note_id)}>{o.name}</button>
      {amount && <div className="price"><span className={amount.length > 14 ? "long" : ""}>{amount}</span>{terms && <small>{terms}</small>}</div>}
      <div className="kv">
        <div><small>Deliverables</small><b>{o.deliverables?.length || "None listed"}</b>{!!o.deliverables?.length && <p className="muted" style={{ marginTop: 4 }}>{o.deliverables.join(", ")}</p>}</div>
        <div><small>Ideal client</small><b>{o.ideal_client || "Not described"}</b></div>
      </div>
      {about && <p className="muted">{about.length > 280 ? `${about.slice(0, 279).trimEnd()}…` : about}</p>}
      {!o.ai_summary && <Pending />}
      <div className="acts"><Link className="hud-btn" href="/ask/" onClick={() => handOff("ask", `Which clients would ${o.name} fit?`)}>Ask about this offer</Link><button className="hud-btn ghost" onClick={onEdit}>Edit</button></div>
    </article>
  );
}

export default function LibraryPage() {
  const lib = useLibrary();
  const { pushToast, dataChanged } = useBrain();
  const [edit, setEdit] = useState<{ kind: Kind; item: Fw | Of | null } | null>(null);
  const [show, setShow] = useState<"all" | Kind>("all");
  const d = lib.data;
  const offers = d?.offers.map((o, i) => <OfferCard key={o.id} o={o} i={i} usedIn={d.frameworks.filter((f) => f.framework_offers.some((x) => x.offer_id === o.id)).length} onEdit={() => setEdit({ kind: "offer", item: o })} />) ?? [];
  const frameworks = d?.frameworks.map((f, i) => <FrameworkCard key={f.id} f={f} i={i} usage={d.usage.get(f.id)} onEdit={() => setEdit({ kind: "framework", item: f })}
    offers={f.framework_offers.flatMap((x) => d.offers.find((o) => o.id === x.offer_id)?.name ?? [])} />) ?? [];
  // both kinds: offers left, frameworks right; one kind: spread over both columns
  const list = show === "offer" ? offers : frameworks;
  const cols = show === "all" && offers.length && frameworks.length ? [offers, frameworks] : show === "all" ? [[...offers, ...frameworks]] : [list.filter((_, i) => i % 2 === 0), list.filter((_, i) => i % 2 === 1)];

  return (
    <>
      <main className="page pg">
        <PageHead title="Library" sub="Your offers and frameworks: the things you sell and how you sell them.">
          <button className="hud-btn" onClick={() => setEdit({ kind: "framework", item: null })}>+ Framework</button>
          <button className="hud-btn pri" onClick={() => setEdit({ kind: "offer", item: null })}>+ Offer</button>
        </PageHead>
        <ErrorLine>{lib.error}</ErrorLine>
        {lib.loading && <Loading />}
        {d && (
          <>
            <Seg<"all" | Kind> label="Show" value={show} onChange={setShow}
              options={[["all", `All ${d.frameworks.length + d.offers.length}`], ["offer", `Offers ${d.offers.length}`], ["framework", `Frameworks ${d.frameworks.length}`]]} />
            {show !== "offer" && d.frameworks.length === 0 && <p className="empty">No frameworks yet. Use “+ Framework”.</p>}
            {show !== "framework" && d.offers.length === 0 && <p className="empty">No offers yet. Use “+ Offer”.</p>}
            <div className="lib">{cols.map((c, i) => <div key={`${show}${i}`} className="lib-col">{c}</div>)}</div>
          </>
        )}
      </main>
      <Drawer open={!!edit} onClose={() => setEdit(null)} title={edit ? `${edit.item ? "Edit" : "Add"} ${edit.kind}` : ""}>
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
      <div className="frow"><button className="hud-btn pri" disabled={busy}>Save</button>{msg && <span className={busy ? "muted" : "c-err"}>{msg}</span>}</div>
    </form>
  );
}
