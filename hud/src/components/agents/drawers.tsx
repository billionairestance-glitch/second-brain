"use client";
import { useState, type ReactNode } from "react";
import { sb } from "@/lib/supabase";
import { useBrain } from "@/lib/brain/BrainProvider";
import { fmtDateTime } from "@/lib/app/fmt";
import { createKey, firstMessage, routineMessage, SERVER_URL, STATUS, statusOf, type Agent, type Team } from "@/lib/agents/team";
import { Drawer } from "@/components/ui/ui";
import { ActionCard, Copy, tint, TrapFocus, why } from "./parts";

function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children: ReactNode }) {
  return (
    <li className={`ag-step${done ? " done" : ""}`}>
      <span className="ag-no" aria-hidden>{done ? "✓" : n}</span>
      <div><h3>{title}<span className="sr-only">{done ? " (done)" : ""}</span></h3>{children}</div>
    </li>
  );
}
const Field = ({ name, value, copy, children }: { name: string; value: ReactNode; copy?: string; children?: ReactNode }) => (
  <div className="ag-fld"><small>{name}</small><code>{value}</code>{copy ? <Copy text={copy} name={`Copy ${name}`}>Copy</Copy> : children}</div>
);

/** The four steps that bring a person's Grok bots onto this page. Each step ticks itself from real data. */
export function ConnectDrawer({ team, onClose, onStarter, reload }: { team: Team; onClose: () => void; onStarter: () => void; reload: () => void }) {
  const { pushToast } = useBrain();
  const [key, setKey] = useState<string | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const active = team.keys.filter((k) => !k.revoked_at), reached = active.some((k) => k.first_used_at);
  const now = team.at, connected = team.agents.filter((a) => a.state === "connected"), bearer = key ? `Bearer ${key}` : undefined;

  async function make() {
    setBusy(true); setErr("");
    try { setKey(await createKey()); reload(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  }
  async function revoke(id: string, hint: string) {
    if (!window.confirm(`Revoke the key ending in ${hint}? Every bot that uses it loses access at once. This can't be undone.`)) return;
    const r = await sb().from("agent_keys").update({ revoked_at: new Date().toISOString() }).eq("id", id);
    if (r.error) return setErr(why(r.error));
    if (key?.endsWith(hint)) setKey(null);
    pushToast({ level: "info", title: "Key revoked" });
    reload();
  }
  const row = (a: Agent) => {
    const [label, chip] = STATUS[statusOf(a, now)];
    return (
      <li key={a.id}><span>{a.name}</span><span className={`chip ${chip}`}>{label}</span><Copy text={firstMessage(team, a)} name={`Copy first message for ${a.name}`}>Copy first message</Copy></li>
    );
  };
  const groups = team.departments.map((d) => ({ d, list: team.agents.filter((a) => a.department_id === d.id).sort((a, b) => Number(b.role === "coo") - Number(a.role === "coo")) })).filter((g) => g.list.length);

  return (
    <Drawer open onClose={onClose} title="Connect Grok bots" className="ag-sheet">
      <TrapFocus />
      <div className="pg ag-dr">
        <p className="ag-hint">Your bots live in Grok. These four steps let them report to this page. The connector is added once, for all bots.</p>
        <ErrorNote text={err} />
        <ol className="ag-steps">
          <Step n={1} title="Create a key" done={active.length > 0}>
            <p>The key is like a password for your bots. It is shown once, so keep this panel open until step 2 is done.</p>
            {key ? (
              <div className="ag-key"><code>{key}</code><Copy text={key} name="Copy the key">Copy key</Copy></div>
            ) : (
              <button type="button" className={`hud-btn sm${active.length ? "" : " pri"}`} disabled={busy} onClick={() => void make()}>{active.length ? "Create another key" : "Create a key"}</button>
            )}
            {!key && active.length > 0 && <p className="ag-meta">You have a key ending in {active[0].key_hint}. A key can not be shown again: if you lost it, create another one and revoke the old one below.</p>}
          </Step>

          <Step n={2} title="Add BrainOS to Grok" done={reached}>
            <ol className="ag-do">
              <li>Open the Grok desktop app. Bottom left, next to your profile, press the grid icon <b>Connect apps</b>.</li>
              <li>Scroll to the bottom and press <b>Add a custom connector</b>.</li>
              <li>Fill in the fields below, then press <b>Add plugin</b>.</li>
            </ol>
            <Field name="Name" value="BrainOS" copy="BrainOS" />
            <Field name="Type" value="Remote HTTPS"><small>already chosen</small></Field>
            <Field name="Server URL" value={SERVER_URL} copy={SERVER_URL} />
            <Field name="HTTP header, Key" value="Authorization" copy="Authorization" />
            <Field name="HTTP header, Value" value={key ? `Bearer ${key.slice(0, 8)}…${key.slice(-4)}` : "Bearer <your key>"} copy={bearer}><small>{active.length ? "needs a new key" : "create a key first"}</small></Field>
            <p className="ag-meta">Leave Client ID empty. The value is hidden behind dots: it should be long, about 54 dots.</p>
            <p className={`ag-live${reached ? " ok" : ""}`} role="status"><i aria-hidden />{reached ? "Grok reached BrainOS" : "Waiting for Grok…"}</p>
          </Step>

          <Step n={3} title="Create your bots" done={connected.length > 0}>
            <p>In Grok, create a bot with the agent&apos;s name, then paste its first message into the chat. One bot is enough to start{team.agents.some((a) => a.role === "coo") ? "; the COO is a good first one" : ""}.</p>
            {groups.length ? groups.map(({ d, list }) => (
              <details key={d.id} className="ag-team" open={d.key === "lead"} style={tint(d.color)}>
                <summary><i aria-hidden />{d.name}<small>{list.filter((a) => a.state === "connected").length} of {list.length} connected</small></summary>
                <ul>{list.map(row)}</ul>
              </details>
            )) : (
              <div className="ag-empty"><b>No agents planned yet</b><p>Any bot that calls connect_agent appears here by itself. You can also start from a ready-made team.</p><button type="button" className="hud-btn sm" onClick={onStarter}>Use the starter team</button></div>
            )}
          </Step>

          <Step n={4} title="Give them a schedule" done={team.routine}>
            <p>Paste the routine into the same chat, so the bot works without you asking. This ticks once a routine reports its first run.</p>
            {connected.length ? <ul className="ag-team ag-flat">{connected.map((a) => <li key={a.id}><span>{a.name}</span><small>{a.cadence}</small><Copy text={routineMessage(a)} name={`Copy routine for ${a.name}`}>Copy routine</Copy></li>)}</ul>
              : <p className="ag-meta">Connected bots appear here.</p>}
          </Step>
        </ol>

        <h3 className="ag-h">Keys</h3>
        {!team.keys.length && <p className="ag-meta">No keys yet.</p>}
        <ul className="ag-keys">
          {team.keys.map((k) => (
            <li key={k.id}>
              <span><b>{k.label}</b> <code>…{k.key_hint}</code><small>Created {fmtDateTime(k.created_at)} · {k.last_used_at ? `last used ${fmtDateTime(k.last_used_at)}` : "never used"}</small></span>
              {k.revoked_at ? <span className="chip">Revoked</span> : <button type="button" className="hud-btn sm ag-rm" onClick={() => void revoke(k.id, k.key_hint)}>Revoke</button>}
            </li>
          ))}
        </ul>
        <p className="ag-meta">Anyone who has a key can read what your agents may read, and write logs and notes in their name. They can&apos;t approve, publish, pay for or delete anything. If a key leaks, revoke it and create a new one.</p>

        <details className="ag-help">
          <summary>Something not working?</summary>
          <dl>
            <dt>Grok shows a Connect button, or &quot;Couldn&apos;t start sign-in&quot;</dt><dd>The header is missing or wrong. Remove the connector and add it again. The header Key is <code>Authorization</code>, and the Value starts with <code>Bearer</code>, a space, then the key itself, not the key&apos;s name.</dd>
            <dt>It worked before and stopped</dt><dd>Check that the key above is not revoked. A revoked key can&apos;t come back: create a new one and change the header in Grok.</dd>
            <dt>Grok is connected, but the bot is not on this page</dt><dd>The bot has not called the tool yet. Send it: &quot;Call connect_agent from the BrainOS connector now.&quot;</dd>
            <dt>Grok asks you to approve each call</dt><dd>That is Grok&apos;s own safety check. Allow the BrainOS tools for that bot. A routine waits up to 30 minutes for your answer.</dd>
          </dl>
        </details>
      </div>
    </Drawer>
  );
}
const ErrorNote = ({ text }: { text: string }) => (text ? <p className="ag-err" role="alert">{text}</p> : null);

/** Everything that waits for the owner, by department; what a head marked ready comes first. */
export function ApprovalsDrawer({ team, onClose, onOpen, reload }: { team: Team; onClose: () => void; onOpen: (a: Agent) => void; reload: () => void }) {
  const byId = new Map(team.agents.map((a) => [a.id, a]));
  const groups = [...team.departments.map((d) => ({ id: d.id, name: d.name, color: d.color })), { id: null, name: "Other", color: "#8b7cff" }]
    .map((g) => ({ ...g, items: team.pending.filter((p) => (byId.get(p.agent_id)?.department_id ?? null) === g.id).sort((a, b) => Number(b.review === "ready") - Number(a.review === "ready") || a.created_at.localeCompare(b.created_at)) }))
    .filter((g) => g.items.length);
  return (
    <Drawer open onClose={onClose} title="Waiting for you" className="ag-sheet">
      <TrapFocus />
      <div className="pg ag-dr">
        <p className="ag-hint">Nothing here is published, sent or paid for until you approve it. The bot hears your answer the next time it checks in.</p>
        {!groups.length && <div className="ag-empty"><b>Nothing is waiting</b><p>When a bot needs your go-ahead, it appears here.</p></div>}
        {groups.map((g) => (
          <section key={g.id ?? "other"} style={tint(g.color)}>
            <h3 className="ag-h ag-hd"><i aria-hidden />{g.name}<small>{g.items.length}</small></h3>
            {g.items.map((a) => {
              const who = byId.get(a.agent_id);
              return <ActionCard key={a.id} a={a} onDone={reload} by={who ? <button type="button" className="linkish" onClick={() => onOpen(who)}>{who.name}</button> : team.names.get(a.agent_id) ?? "Removed agent"} />;
            })}
          </section>
        ))}
      </div>
    </Drawer>
  );
}
