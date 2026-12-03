// Second Brain web interface. Plain ES modules, no build step (works on GitHub Pages).
// Security: every value from the database is inserted as TEXT (textContent via h()), never as HTML,
// and links are only rendered for http(s) URLs. Data access = your Supabase session + RLS.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./config.js";

const sb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
});

// ---------- tiny DOM helpers ----------
const $ = (sel) => document.querySelector(sel);

function safeUrl(u) {
  try {
    const x = new URL(u);
    return x.protocol === "https:" || x.protocol === "http:";
  } catch {
    return false;
  }
}

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "href") {
      if (safeUrl(v)) el.setAttribute("href", v);
    } else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const fill = (el, ...nodes) => el.replaceChildren(...nodes.flat(Infinity).filter((n) => n != null && n !== false));
const empty = (text) => h("div", { class: "empty" }, text);
const loading = () => h("div", { class: "spinner" }, "Loading…");
const extLink = (url, text = "Open source ↗") =>
  safeUrl(url) ? h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, text) : null;
const badge = (text, kind = "") => (text ? h("span", { class: `badge ${kind}` }, text) : null);
const typeBadge = (t) => (t ? badge(String(t).replace("_", " "), "neutral") : null);

function fmtDate(d) {
  if (!d) return "";
  const date = new Date(d.length === 10 ? `${d}T12:00:00` : d);
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3500);
}

function friendly(msg) {
  if (/credit balance is too low/i.test(msg)) {
    return "Claude can't respond right now: the Anthropic account has no API credits (console.anthropic.com → Plans & Billing). Search still works without it.";
  }
  if (/ANTHROPIC_API_KEY is not set/i.test(msg)) return "Claude isn't configured (ANTHROPIC_API_KEY secret missing). Search still works.";
  return msg;
}

async function invoke(name, body) {
  const { data, error } = await sb.functions.invoke(name, { body });
  if (error) {
    let msg = error.message;
    try {
      const j = await error.context.json();
      msg = j.error || j.message || JSON.stringify(j);
    } catch { /* keep generic message */ }
    throw new Error(msg);
  }
  return data;
}

function must({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}

// ---------- auth ----------
async function boot() {
  const { data } = await sb.auth.getSession();
  if (data.session) showApp(data.session);
  else showLogin();
  sb.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") showLogin();
    if (event === "SIGNED_IN" && session && $("#app-view").hidden) showApp(session);
  });
}

function showLogin() {
  $("#app-view").hidden = true;
  $("#login-view").hidden = false;
  $("#login-email").focus();
}

function showApp(session) {
  $("#login-view").hidden = true;
  $("#app-view").hidden = false;
  $("#user-email").textContent = session.user.email ?? "";
  loadClients().then(() => showTab("dashboard"));
}

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = e.submitter ?? e.target.querySelector("button[type=submit], button:not([type])");
  btn.disabled = true;
  $("#login-error").textContent = "";
  const { data, error } = await sb.auth.signInWithPassword({
    email: $("#login-email").value.trim(),
    password: $("#login-password").value,
  });
  btn.disabled = false;
  $("#login-password").value = "";
  if (error) $("#login-error").textContent = error.message;
  else showApp(data.session);
});

$("#sign-out").addEventListener("click", () => sb.auth.signOut());

// ---------- tabs ----------
const loaders = {
  dashboard: loadDashboard,
  search: () => $("#search-q").focus(),
  ask: () => $("#ask-q").focus(),
  clients: loadClientsTab,
  library: loadLibrary,
  capture: () => {
    if (!$("#cap-date").value) $("#cap-date").value = new Date().toISOString().slice(0, 10);
  },
};

function showTab(name) {
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  document.querySelectorAll(".tab").forEach((s) => (s.hidden = s.id !== `tab-${name}`));
  Promise.resolve()
    .then(() => loaders[name]?.())
    .catch((e) => toast(e.message));
}
$("#tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tab]");
  if (b) showTab(b.dataset.tab);
});

// ---------- clients cache (for filters + capture) ----------
let clients = [];
async function loadClients() {
  clients = must(await sb.from("clients").select("id, name, company, status, industry, notes").order("name"));
  for (const sel of ["#search-client", "#ask-client"]) {
    const s = $(sel);
    fill(s, h("option", { value: "" }, "All clients"), clients.map((c) => h("option", { value: c.id }, c.name)));
  }
  fill($("#client-names"), clients.map((c) => h("option", { value: c.name })));
}
const clientName = (id) => clients.find((c) => c.id === id)?.name ?? null;

// ---------- dashboard ----------
async function loadDashboard() {
  fill($("#action-items"), loading());
  fill($("#recent-notes"), loading());
  fill($("#attention"), loading());
  fill($("#digests"), loading());

  const [notesCount, items, recent, attention, digests] = await Promise.all([
    sb.from("notes").select("id", { count: "exact", head: true }),
    sb.from("v_open_action_items").select("*").limit(60),
    sb.from("v_recent_notes").select("*").limit(20),
    sb.from("v_untagged_or_stale").select("*").limit(30),
    sb.from("digests").select("id, kind, period_start, period_end, summary").order("period_start", { ascending: false }).limit(6),
  ]);
  const allOpen = must(items);
  const openItems = allOpen.filter((i) => i.is_mine !== false); // mine (owner is me / an internal attendee)
  const othersItems = allOpen.filter((i) => i.is_mine === false);
  const att = must(attention);

  const stat = (num, lbl, cls = "") => h("div", { class: `stat ${cls}` }, h("div", { class: "num" }, num), h("div", { class: "lbl" }, lbl));
  const overdue = openItems.filter((i) => i.overdue).length;
  fill(
    $("#stats"),
    stat(notesCount.count ?? 0, "notes"),
    stat(openItems.length, "my open items"),
    stat(overdue, "overdue", overdue ? "warn" : ""),
    stat(att.length, "need attention", att.length ? "warn" : ""),
    stat(clients.length, "clients"),
  );

  // action items: mine first; items owned by other people are listed separately (never deleted)
  const renderItem = (a) =>
        h(
          "div",
          { class: "item" },
          h("button", {
            class: "ghost small-btn",
            title: "Mark done",
            onclick: async (ev) => {
              ev.target.disabled = true;
              const { data, error } = await sb.rpc("set_action_item_done", { p_call_id: a.call_id, p_item_id: a.action_item_id, p_done: true });
              if (error || !data) {
                ev.target.disabled = false;
                return toast(error?.message ?? "Could not update the item");
              }
              toast("Marked done");
              loadDashboard();
            },
          }, "✓ Done"),
          h(
            "div",
            { class: "main" },
            h("div", {}, a.text),
            h(
              "div",
              { class: "meta" },
              a.owner && h("span", {}, a.owner),
              a.overdue ? badge(`overdue · ${fmtDate(a.due_date)}`, "bad") : a.due_date ? badge(`due ${fmtDate(a.due_date)}`, "warn") : a.due_raw ? badge(a.due_raw, "neutral") : null,
              a.client_name && badge(a.client_name),
              a.note_title && h("a", { href: "#", onclick: (e) => (e.preventDefault(), openNote(a.note_id)) }, a.note_title),
              a.source_url && extLink(a.source_url, "▶ recording"),
            ),
          ),
        );
  fill($("#action-items"), openItems.length ? openItems.map(renderItem) : empty("Nothing open. 🎉"));
  $("#others-head").textContent = `Owned by others (${othersItems.length})`;
  $("#others-wrap").hidden = !othersItems.length;
  fill($("#others-items"), othersItems.map(renderItem));

  // recent notes
  const rec = must(recent);
  fill(
    $("#recent-notes"),
    rec.length
      ? rec.map((n) =>
        h(
          "div",
          { class: "item" },
          h(
            "div",
            { class: "main" },
            h("div", { class: "title", onclick: () => openNote(n.note_id) }, n.title),
            h(
              "div",
              { class: "meta" },
              fmtDate(n.note_date),
              typeBadge(n.source_type),
              n.client_name && badge(n.client_name),
              !n.is_embedded && badge("indexing…", "warn"),
              !n.is_auto_tagged && badge("not AI-tagged", "neutral"),
            ),
            n.topic_tags?.length ? h("div", { class: "tagrow" }, n.topic_tags.map((t) => badge(t))) : null,
          ),
        )
      )
      : empty("No notes in the last 30 days."),
  );

  // needs attention
  const reasonLabel = {
    no_topic_tags: "no topic tags", not_embedded: "not indexed", embedding_stale: "index stale",
    chunks_missing_embedding: "indexing…", not_auto_tagged: "not AI-tagged", tags_stale: "tags stale",
    no_summary: "no summary", call_without_client: "no client", very_short: "very short",
  };
  fill(
    $("#attention"),
    att.length
      ? att.map((n) =>
        h(
          "div",
          { class: "item" },
          h(
            "div",
            { class: "main" },
            h("div", { class: "title", onclick: () => openNote(n.note_id) }, n.title),
            h("div", { class: "meta" }, fmtDate(n.note_date), typeBadge(n.source_type)),
            h("div", { class: "tagrow" }, (n.reasons ?? []).map((r) => badge(reasonLabel[r] ?? r, "warn"))),
          ),
        )
      )
      : empty("Everything is tagged and indexed."),
  );

  // digests
  const dg = must(digests);
  fill(
    $("#digests"),
    dg.length
      ? dg.map((d) =>
        h(
          "div",
          { class: "item" },
          h(
            "div",
            { class: "main" },
            h("div", { class: "meta" }, badge(d.kind, d.kind === "weekly" ? "" : "neutral"),
              d.kind === "weekly" ? `${fmtDate(d.period_start)} – ${fmtDate(d.period_end)}` : fmtDate(d.period_start)),
            h("div", { class: "excerpt" }, d.summary ?? ""),
          ),
        )
      )
      : empty("No digests yet. The nightly job writes one each day."),
  );
}

$("#run-weekly").addEventListener("click", async (e) => {
  e.target.disabled = true;
  try {
    await invoke("weekly-review", {});
    toast("Weekly review written");
    loadDashboard();
  } catch (err) {
    toast(friendly(err.message));
  } finally {
    e.target.disabled = false;
  }
});

// ---------- note drawer ----------
async function openNote(id) {
  const drawer = $("#drawer");
  drawer.hidden = false;
  fill($("#drawer-body"), loading());
  try {
    const n = must(
      await sb
        .from("notes")
        .select("id, title, summary, body, note_date, client_id, sources(type, origin, url), note_tags(added_by, tags(name, kind)), calls(action_items, decisions, attendees)")
        .eq("id", id)
        .single(),
    );
    const call = (n.calls ?? [])[0];
    const tags = (n.note_tags ?? []).filter((t) => t.tags);
    fill(
      $("#drawer-body"),
      h("h2", {}, n.title),
      h(
        "div",
        { class: "meta", style: "margin-top:6px" },
        fmtDate(n.note_date),
        typeBadge(n.sources?.type),
        n.sources?.origin && badge(n.sources.origin, "neutral"),
        clientName(n.client_id) && badge(clientName(n.client_id)),
        extLink(n.sources?.url),
      ),
      tags.length ? h("div", { class: "tagrow" }, tags.map((t) => badge(`${t.tags.kind}: ${t.tags.name}`, t.tags.kind === "topic" ? "" : "neutral"))) : null,
      n.summary && h("div", { class: "section" }, h("h3", {}, "Summary"), h("div", { class: "excerpt" }, n.summary)),
      call?.action_items?.length
        ? h("div", { class: "section" }, h("h3", {}, "Action items"),
          h("ul", { class: "plain" }, call.action_items.map((a) =>
            h("li", {}, a.done ? "✓ " : "", a.text, a.owner ? ` (${a.owner})` : "", a.due ? ` · due ${a.due}` : "", " ",
              a.playback_url ? extLink(a.playback_url, "▶") : null))))
        : null,
      call?.decisions?.length
        ? h("div", { class: "section" }, h("h3", {}, "Decisions"), h("ul", { class: "plain" }, call.decisions.map((d) => h("li", {}, d.text))))
        : null,
      h("div", { class: "section" }, h("h3", {}, "Full note"), h("div", { class: "note-body" }, n.body)),
    );
  } catch (e) {
    fill($("#drawer-body"), h("p", { class: "error" }, e.message));
  }
}
function closeDrawer() {
  $("#drawer").hidden = true;
}
$("#drawer-close").addEventListener("click", closeDrawer);
$("#drawer").addEventListener("click", (e) => {
  if (e.target.id === "drawer") closeDrawer();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeDrawer();
});

// ---------- search ----------
$("#search-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const out = $("#search-results");
  fill(out, loading());
  const body = { query: $("#search-q").value.trim(), match_count: 20 };
  if ($("#search-client").value) body.client_id = $("#search-client").value;
  if ($("#search-from").value) body.date_from = $("#search-from").value;
  if ($("#search-to").value) body.date_to = $("#search-to").value;
  try {
    const { results } = await invoke("search", body);
    fill(
      out,
      results.length
        ? results.map((r) =>
          h(
            "div",
            { class: "card" },
            h("div", { class: "title", style: "font-weight:600;cursor:pointer", onclick: () => openNote(r.note_id) }, r.title),
            h(
              "div",
              { class: "meta" },
              fmtDate(r.date),
              typeBadge(r.source_type),
              clientName(r.client_id) && badge(clientName(r.client_id)),
              r.similarity != null && badge(`${Math.round(r.similarity * 100)}% match`, "neutral"),
              extLink(r.url),
            ),
            r.excerpts.slice(0, 2).map((x) => h("div", { class: "excerpt" }, x)),
          )
        )
        : empty("No matches."),
    );
  } catch (err) {
    fill(out, h("div", { class: "notice bad" }, friendly(err.message)));
  }
});

// ---------- ask ----------
$("#ask-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const out = $("#ask-result");
  const btn = e.submitter ?? e.target.querySelector("button[type=submit], button:not([type])");
  btn.disabled = true;
  fill(out, h("div", { class: "card" }, h("div", { class: "spinner" }, "Thinking… (searching your notes, then asking Claude)")));
  const body = { question: $("#ask-q").value.trim() };
  if ($("#ask-client").value) body.client_id = $("#ask-client").value;
  try {
    const r = await invoke("ask", body);
    const byRef = new Map((r.citations ?? []).map((c) => [c.ref, c]));
    // Render the answer as text, turning [n] markers into buttons that open the cited note.
    const parts = (r.answer ?? "").split(/(\[\d+\])/g).map((p) => {
      const m = p.match(/^\[(\d+)\]$/);
      if (m && byRef.has(Number(m[1]))) {
        const c = byRef.get(Number(m[1]));
        return h("button", { class: "cite", title: c.title, onclick: () => openNote(c.note_id) }, m[1]);
      }
      return p;
    });
    fill(
      out,
      h(
        "div",
        { class: "card" },
        h("div", { class: "answer" }, parts),
        r.citations?.length
          ? h("div", { class: "section" }, h("h3", {}, "Sources"),
            h("div", { class: "list" }, r.citations.map((c) =>
              h("div", { class: "item" },
                h("span", { class: "cite" }, c.ref),
                h("div", { class: "main" },
                  h("div", { class: "title", onclick: () => openNote(c.note_id) }, c.title),
                  h("div", { class: "meta" }, fmtDate(c.date), typeBadge(c.source_type), extLink(c.url)))))))
          : null,
      ),
    );
  } catch (err) {
    fill(out, h("div", { class: "notice" }, friendly(err.message)));
  } finally {
    btn.disabled = false;
  }
});

// ---------- clients ----------
async function loadClientsTab() {
  await loadClients();
  fill(
    $("#client-list"),
    clients.length
      ? clients.map((c) =>
        h("div", { class: "item" },
          h("div", { class: "main" },
            h("div", { class: "title", onclick: () => showClient(c.id) }, c.name),
            h("div", { class: "meta" }, c.company, badge(c.status, c.status === "active" ? "ok" : "neutral")))))
      : empty("No clients yet. They're created when you capture a note with a client name."),
  );
}

async function showClient(id) {
  const c = clients.find((x) => x.id === id);
  const box = $("#client-detail");
  const briefBox = h("div", {});
  const timeline = h("div", { class: "list" }, loading());
  const briefBtn = (withAi) =>
    h("button", {
      class: withAi ? "primary" : "ghost",
      onclick: async (e) => {
        e.target.disabled = true;
        fill(briefBox, loading());
        try {
          renderBrief(briefBox, await invoke("pre-call-brief", { client_id: id, include_brief: withAi }));
        } catch (err) {
          fill(briefBox, h("div", { class: "notice" }, friendly(err.message)));
        } finally {
          e.target.disabled = false;
        }
      },
    }, withAi ? "Pre-call brief + AI summary" : "Pre-call brief");
  fill(
    box,
    h("h2", {}, c.name),
    h("div", { class: "meta" }, c.company, c.industry, badge(c.status, c.status === "active" ? "ok" : "neutral")),
    c.notes && h("p", { class: "muted" }, c.notes),
    h("div", { class: "row" }, briefBtn(false), briefBtn(true)),
    briefBox,
    h("div", { class: "section" }, h("h3", {}, "Timeline"), timeline),
  );
  const rows = must(await sb.from("v_client_timeline").select("*").eq("client_id", id).limit(100));
  fill(
    timeline,
    rows.length
      ? rows.map((r) =>
        h("div", { class: "item" },
          h("div", { class: "main" },
            h("div", { class: "title", onclick: () => r.note_id && openNote(r.note_id) }, r.title),
            h("div", { class: "meta" }, fmtDate(r.event_date), badge(r.event_type === "framework_applied" ? "framework applied" : r.source_type, "neutral"), extLink(r.source_url)),
            r.summary && h("div", { class: "excerpt" }, r.summary))))
      : empty("Nothing yet for this client."),
  );
}

function renderBrief(box, b) {
  const sec = (title, items, render) =>
    h("div", { class: "section" }, h("h3", {}, title), items?.length ? h("div", { class: "list" }, items.map(render)) : empty("None."));
  fill(
    box,
    b.brief?.text && h("div", { class: "section card" }, h("h3", {}, "AI brief"), h("div", { class: "answer" }, b.brief.text)),
    sec("Open action items", b.open_action_items, (a) =>
      h("div", { class: "item" }, h("div", { class: "main" }, h("div", {}, a.text),
        h("div", { class: "meta" }, a.owner, a.overdue ? badge("overdue", "bad") : a.due ? badge(`due ${a.due}`, "warn") : null,
          h("a", { href: "#", onclick: (e) => (e.preventDefault(), openNote(a.note_id)) }, a.title))))),
    sec("Recent calls", b.recent_calls, (cl) =>
      h("div", { class: "item" }, h("div", { class: "main" },
        h("div", { class: "title", onclick: () => openNote(cl.note_id) }, cl.title),
        h("div", { class: "meta" }, fmtDate(cl.date), extLink(cl.url)),
        cl.summary && h("div", { class: "excerpt" }, cl.summary)))),
    sec("Past decisions", b.decisions, (d) =>
      h("div", { class: "item" }, h("div", { class: "main" }, h("div", {}, d.text), h("div", { class: "meta" }, fmtDate(d.date), d.title)))),
    sec("Most relevant frameworks & offers", b.relevant_frameworks_and_offers, (r) =>
      h("div", { class: "item" }, h("div", { class: "main" },
        h("div", { class: "title", onclick: () => r.note_id && openNote(r.note_id) }, r.name),
        h("div", { class: "meta" }, badge(r.kind), badge(`${Math.round(r.similarity * 100)}% match`, "neutral"), r.price_range),
        r.use_when && h("div", { class: "excerpt" }, `Use when: ${r.use_when}`)))),
  );
}

// ---------- library ----------
async function loadLibrary() {
  fill($("#frameworks"), loading());
  fill($("#offers"), loading());
  const [fw, of] = await Promise.all([
    sb.from("v_frameworks_library").select("*"),
    sb.from("offers").select("id, name, description, price_range, ideal_client, note_id").order("name"),
  ]);
  const fws = must(fw);
  fill(
    $("#frameworks"),
    fws.length
      ? fws.map((f) =>
        h("div", { class: "item" }, h("div", { class: "main" },
          h("div", { class: "title", onclick: () => f.note_id && openNote(f.note_id) }, f.name),
          h("div", { class: "meta" }, `used ${f.usage_count}×`, f.last_used && `last ${fmtDate(f.last_used)}`,
            (f.linked_offers ?? []).map((o) => badge(o.name))),
          f.use_when && h("div", { class: "excerpt" }, `Use when: ${f.use_when}`))))
      : empty("No frameworks yet. Capture one with type “Framework”."),
  );
  const ofs = must(of);
  fill(
    $("#offers"),
    ofs.length
      ? ofs.map((o) =>
        h("div", { class: "item" }, h("div", { class: "main" },
          h("div", { class: "title", onclick: () => o.note_id && openNote(o.note_id) }, o.name),
          h("div", { class: "meta" }, o.price_range && badge(o.price_range, "neutral")),
          o.ideal_client && h("div", { class: "excerpt" }, `Ideal client: ${o.ideal_client}`))))
      : empty("No offers yet. Capture one with type “Offer”."),
  );
}

// ---------- capture ----------
$("#capture-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = e.submitter ?? e.target.querySelector("button[type=submit], button:not([type])");
  const status = $("#cap-status");
  btn.disabled = true;
  status.textContent = "Saving…";
  const body = { type: $("#cap-type").value, origin: "manual", content: $("#cap-content").value };
  if ($("#cap-title").value.trim()) body.title = $("#cap-title").value.trim();
  if ($("#cap-client").value.trim()) body.client = $("#cap-client").value.trim();
  if ($("#cap-url").value.trim()) body.url = $("#cap-url").value.trim();
  if ($("#cap-date").value) body.occurred_at = `${$("#cap-date").value}T12:00:00`;
  try {
    const r = await invoke("ingest", body);
    if (r.status === "duplicate") status.textContent = "Already in your Second Brain (duplicate skipped).";
    else {
      status.textContent = `Saved ✓ ${r.chunks} chunk(s), searchable now; meaning-search ready in a minute.` +
        (r.redactions ? ` ${r.redactions} secret(s) redacted.` : "");
      $("#cap-content").value = "";
      $("#cap-title").value = "";
      $("#cap-url").value = "";
      loadClients();
    }
  } catch (err) {
    status.textContent = friendly(err.message);
  } finally {
    btn.disabled = false;
  }
});

boot();
