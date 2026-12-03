// Second Brain web interface. Plain ES modules, no build step (works on GitHub Pages).
// Security: every value from the database is inserted as TEXT (textContent via h()), never as HTML,
// and links are only rendered for http(s) URLs. Data access = your Supabase session + RLS.
// Anything searchable (notes, frameworks, offers) is written through the `ingest` function.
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
      if (safeUrl(v) || v === "#") el.setAttribute("href", v);
    } else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  // .meta rows are flex rows with a gap; give each text piece its own span so adjacent strings don't run together
  const wrapText = el.classList.contains("meta");
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false || c === "") continue;
    el.append(c instanceof Node ? c : wrapText ? h("span", {}, String(c)) : document.createTextNode(String(c)));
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
const link = (text, fn) => h("a", { href: "#", onclick: (e) => (e.preventDefault(), fn()) }, text);

const pad = (n) => String(n).padStart(2, "0");
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => isoDay(new Date());
const addDays = (n, from = new Date()) => {
  const d = new Date(from);
  d.setDate(d.getDate() + n);
  return d;
};

function fmtDate(d) {
  if (!d) return "";
  const date = new Date(d.length === 10 ? `${d}T12:00:00` : d);
  return date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}
const fmtDateTime = (d) =>
  d ? new Date(d).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";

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

const submitBtn = (e) => e.submitter ?? e.target.querySelector("button[type=submit], button:not([type])");

// form-field helpers (label + control)
const field = (label, control, cls = "") => h("label", { class: cls }, label, control);
const input = (id, attrs = {}) => h("input", { id, ...attrs });
const select = (id, options, value = "") =>
  h("select", { id }, options.map(([v, t]) => h("option", { value: v, selected: String(v) === String(value ?? "") }, t)));
const clientOptions = (blank = "No client") => [["", blank], ...clients.map((c) => [c.id, c.name])];
const projectOptions = (clientId, blank = "No project") =>
  [["", blank], ...projects.filter((p) => !clientId || p.client_id === clientId || !p.client_id).map((p) => [p.id, p.name])];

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
  // Deep link from the HUD: #calls, #clients, #library, #tasks (or #calls:upcoming)
  const [hashTab, hashSub] = location.hash.slice(1).split(":");
  const startTab = loaders[hashTab] ? hashTab : "calls";
  startHudChrome();
  Promise.all([loadClients(), loadProjects()]).then(() => showTab(startTab, hashSub)).catch((e) => toast(e.message));
}

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = submitBtn(e);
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

// ---------- HUD chrome: clock, system status, background parallax ----------
// Same rules as the HUD header: latest ingest_log row per pipeline family; error/warn = degraded.
const FAMILIES = [
  (e) => ["ingested", "updated", "secret_redacted", "ingest_failed", "chunking_failed"].includes(e),
  (e) => e.startsWith("autotag_"),
  (e) => e.startsWith("embedding_") || e.startsWith("embed_worker_"),
  (e) => e === "ask" || e.startsWith("ask_"),
  (e) => e === "nightly_run",
  (e) => e.startsWith("weekly_review"),
];
let hudChromeStarted = false;
function startHudChrome() {
  if (hudChromeStarted) return;
  hudChromeStarted = true;
  const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Belgrade", weekday: "short", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const tick = () => ($("#hud-clock").textContent = `${fmt.format(new Date()).toUpperCase()} · BELGRADE`);
  tick();
  setInterval(tick, 30_000);
  refreshSysStatus();
  setInterval(refreshSysStatus, 60_000);
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    let raf = 0;
    addEventListener("pointermove", (e) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const dx = (e.clientX / innerWidth - 0.5) * -8, dy = (e.clientY / innerHeight - 0.5) * -8;
        $("#hud-bg").style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      });
    }, { passive: true });
  }
}
async function refreshSysStatus() {
  const { data, error } = await sb.from("ingest_log").select("event, level").order("created_at", { ascending: false }).limit(300);
  const dot = $("#sys-dot"), text = $("#sys-text"), sys = dot.parentElement;
  if (error || !data) {
    sys.dataset.level = "offline";
    text.textContent = "STATUS OFFLINE";
    return;
  }
  const lasts = FAMILIES.map((m) => data.find((r) => m(r.event)));
  const known = lasts.filter(Boolean);
  const degraded = known.filter((r) => r.level === "error" || r.level === "warn").length;
  sys.dataset.level = known.length === 0 ? "offline" : degraded ? "warn" : "ok";
  text.textContent = known.length === 0 ? "NO DATA" : degraded ? `${degraded} DEGRADED` : "ALL SYSTEMS ONLINE";
}

// ---------- tabs ----------
const loaders = {
  dashboard: loadDashboard,
  calls: loadCalls,
  tasks: loadTasksTab,
  clients: loadClientsTab,
  library: loadLibrary,
  ask: () => $("#ask-q").focus(),
};

let currentTab = "dashboard";
const refreshTab = () => Promise.resolve().then(() => loaders[currentTab]?.()).catch((e) => toast(e.message));

function showTab(name, sub) {
  currentTab = name;
  document.querySelectorAll("#tabs button").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === name);
    if (b.dataset.tab === name) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  $("#brand-sub").textContent = name === "dashboard" ? "OVERVIEW" : name.toUpperCase();
  // keep the tab in the URL so reloads and the HUD's links land on the same page
  history.replaceState(null, "", `#${name}${sub ? ":" + sub : ""}`);
  document.querySelectorAll(".tab").forEach((s) => (s.hidden = s.id !== `tab-${name}`));
  if (name === "calls" && sub) callsSub = sub;
  if (name === "tasks" && sub) taskView = sub;
  Promise.resolve()
    .then(() => loaders[name]?.())
    .catch((e) => toast(e.message));
}
$("#tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tab]");
  if (b) showTab(b.dataset.tab);
});
// "View all" links: data-goto="tab" or "tab:subview"
document.addEventListener("click", (e) => {
  const a = e.target.closest("[data-goto]");
  if (!a) return;
  e.preventDefault();
  const [tab, sub] = a.dataset.goto.split(":");
  showTab(tab, sub);
});

// segmented controls: <div class="seg"><button data-v=…>
function segValue(seg) {
  return seg.querySelector("button.on")?.dataset.v;
}
function bindSeg(seg, onChange) {
  seg.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-v]");
    if (!b) return;
    seg.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    onChange(b.dataset.v);
  });
}
function setSeg(seg, v) {
  seg.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x.dataset.v === v));
}

// ---------- caches ----------
let clients = [];
async function loadClients() {
  clients = must(await sb.from("clients").select("id, name, company, status, industry, notes").order("name"));
  for (const sel of ["#nf-client", "#task-f-client"]) {
    const s = $(sel);
    const v = s.value;
    fill(s, h("option", { value: "" }, "All clients"), clients.map((c) => h("option", { value: c.id }, c.name)));
    s.value = v;
  }
  fill($("#client-names"), clients.map((c) => h("option", { value: c.name })));
}
const clientName = (id) => clients.find((c) => c.id === id)?.name ?? null;

let projects = [];
async function loadProjects() {
  projects = must(await sb.from("projects").select("*").order("name"));
  const s = $("#task-f-project");
  const v = s.value;
  fill(s, h("option", { value: "" }, "All projects"), projects.map((p) => h("option", { value: p.id }, p.name)));
  s.value = v;
}
const projectName = (id) => projects.find((p) => p.id === id)?.name ?? null;

// ---------- drawer ----------
function openDrawer(...nodes) {
  $("#drawer").hidden = false;
  fill($("#drawer-body"), ...nodes);
}
function closeDrawer() {
  $("#drawer").hidden = true;
}
$("#drawer-close").addEventListener("click", closeDrawer);
$("#drawer").addEventListener("click", (e) => {
  if (e.target.id === "drawer") closeDrawer();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeDrawer();
    $("#gsearch-panel").hidden = true;
  }
});

async function openNote(id) {
  openDrawer(loading());
  try {
    const n = must(
      await sb
        .from("notes")
        .select("id, title, summary, body, note_date, client_id, sources(type, origin, url), note_tags(added_by, tags(name, kind)), calls(action_items, decisions, attendees)")
        .eq("id", id)
        .single(),
    );
    // Frameworks / offers live in the Library, not as notes.
    if (["framework", "offer"].includes(n.sources?.type)) return openLibraryItem(n.sources.type, n.id);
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
      call?.attendees?.length
        ? h("div", { class: "meta", style: "margin-top:6px" }, "Attendees: ", call.attendees.map((a) => a.name || a.email).filter(Boolean).join(", "))
        : null,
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

// ---------- global search (header) ----------
let searchSeq = 0;
async function runGlobalSearch() {
  const q = $("#gsearch-q").value.trim();
  const panel = $("#gsearch-panel");
  if (q.length < 2) {
    panel.hidden = true;
    return;
  }
  const seq = ++searchSeq;
  panel.hidden = false;
  fill(panel, loading());
  try {
    const { results } = await invoke("search", { query: q, match_count: 12 });
    if (seq !== searchSeq) return;
    fill(
      panel,
      results.length
        ? results.map((r) =>
          h("div", { class: "item clickable", onclick: () => ((panel.hidden = true), openNote(r.note_id)) },
            h("div", { class: "main" },
              h("div", { class: "title" }, r.title),
              h("div", { class: "meta" }, fmtDate(r.date), typeBadge(r.source_type), clientName(r.client_id) && badge(clientName(r.client_id)),
                r.similarity != null && badge(`${Math.round(r.similarity * 100)}% match`, "neutral")),
              r.excerpts?.[0] && h("div", { class: "excerpt" }, r.excerpts[0]))))
        : empty("No matches."),
    );
  } catch (err) {
    if (seq === searchSeq) fill(panel, h("div", { class: "notice bad" }, friendly(err.message)));
  }
}
let searchTimer;
$("#gsearch-q").addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runGlobalSearch, 450);
});
$("#gsearch-q").addEventListener("focus", () => {
  if ($("#gsearch-panel").childElementCount && $("#gsearch-q").value.trim().length >= 2) $("#gsearch-panel").hidden = false;
});
$("#gsearch-form").addEventListener("submit", (e) => {
  e.preventDefault();
  clearTimeout(searchTimer);
  runGlobalSearch();
});
document.addEventListener("click", (e) => {
  if (!e.target.closest("#gsearch-form")) $("#gsearch-panel").hidden = true;
});

// ---------- shared renderers ----------
const reasonLabel = {
  no_topic_tags: "no topic tags", not_embedded: "not indexed", embedding_stale: "index stale",
  chunks_missing_embedding: "indexing…", not_auto_tagged: "not AI-tagged", tags_stale: "tags stale",
  no_summary: "no summary", call_without_client: "no client", very_short: "very short",
};

function noteItem(n) {
  return h("div", { class: "item" },
    h("div", { class: "main" },
      h("div", { class: "title", onclick: () => openNote(n.note_id ?? n.id) }, n.title),
      h("div", { class: "meta" }, fmtDate(n.note_date), typeBadge(n.source_type), (n.client_name ?? clientName(n.client_id)) && badge(n.client_name ?? clientName(n.client_id)),
        n.is_embedded === false && badge("indexing…", "warn")),
      n.summary && h("div", { class: "excerpt clamp" }, n.summary),
      n.tags?.length ? h("div", { class: "tagrow" }, n.tags.map((t) => badge(t))) : null));
}

function attentionItem(n, reload) {
  return h("div", { class: "item" },
    h("button", {
      class: "ghost small-btn",
      title: "Mark done: hides these reasons until the note's content changes",
      onclick: async (ev) => {
        ev.target.disabled = true;
        const { error } = await sb.rpc("dismiss_attention", { p_note_id: n.note_id });
        if (error) {
          ev.target.disabled = false;
          return toast(error.message);
        }
        toast("Marked done");
        reload();
      },
    }, "✓ Done"),
    h("div", { class: "main" },
      h("div", { class: "title", onclick: () => openNote(n.note_id) }, n.title),
      h("div", { class: "meta" }, fmtDate(n.note_date), typeBadge(n.source_type)),
      h("div", { class: "tagrow" }, (n.reasons ?? []).map((r) => badge(reasonLabel[r] ?? r, "warn")))));
}

function digestItem(d) {
  const c = d.content && typeof d.content === "object" ? d.content : null;
  const detail = c
    ? Object.entries(c).filter(([k, v]) => k !== "summary" &&
      ((typeof v === "string" && v.trim()) || typeof v === "number" || (Array.isArray(v) && v.length)))
      .map(([k, v]) => h("div", { class: "section" }, h("h3", {}, k.replaceAll("_", " ")),
        Array.isArray(v)
          ? h("ul", { class: "plain" }, v.slice(0, 50).map((x) => h("li", {}, typeof x === "object" ? (x.title ?? x.text ?? x.name ?? JSON.stringify(x)) : String(x))))
          : h("div", { class: "excerpt" }, String(v))))
    : null;
  return h("details", { class: "item digest" },
    h("summary", {},
      h("span", { class: "meta" }, badge(d.kind, d.kind === "weekly" ? "" : "neutral"),
        d.kind === "weekly" ? `${fmtDate(d.period_start)} – ${fmtDate(d.period_end)}` : fmtDate(d.period_start)),
      h("div", { class: "excerpt clamp" }, d.summary ?? "")),
    h("div", { class: "digest-body" }, h("div", { class: "excerpt" }, d.summary ?? ""), detail));
}

function scheduledItem(s, reload) {
  const actions = [];
  if (s.client_id) actions.push(h("button", { class: "ghost small-btn", onclick: () => briefInDrawer(s.client_id, s.title) }, "Pre-call brief"));
  if (s.status === "scheduled") {
    actions.push(h("button", { class: "ghost small-btn", onclick: () => scheduleForm(s, reload) }, "Edit"));
    actions.push(h("button", {
      class: "ghost small-btn",
      onclick: async (ev) => {
        if (!confirm(`Cancel “${s.title}”?`)) return;
        ev.target.disabled = true;
        const { error } = await sb.from("scheduled_calls").update({ status: "cancelled" }).eq("id", s.id);
        if (error) {
          ev.target.disabled = false;
          return toast(error.message);
        }
        toast("Call cancelled");
        reload();
      },
    }, "Cancel"));
  }
  return h("div", { class: "item" },
    h("div", { class: "main" },
      h("div", { class: "title" }, s.title),
      h("div", { class: "meta" }, fmtDateTime(s.starts_at), `${s.duration_min} min`, clientName(s.client_id) && badge(clientName(s.client_id)),
        s.status !== "scheduled" && badge(s.status, s.status === "done" ? "ok" : "neutral"), extLink(s.meeting_url, "Join ↗")),
      s.agenda && h("div", { class: "excerpt clamp" }, s.agenda),
      h("div", { class: "row" }, actions)));
}

// ---------- dashboard ----------
let dashTaskView = "board";
bindSeg($("#dash-task-view"), (v) => {
  dashTaskView = v;
  renderDashTasks();
});
$("#dash-new-task").addEventListener("click", () => taskEditor(null, {}, loadDashboard));
let dashTasks = [];
function renderDashTasks() {
  const open = dashTasks.filter((t) => t.status !== "done");
  if (dashTaskView === "calendar") renderCalendar($("#dash-tasks"), open, loadDashboard);
  else renderBoard($("#dash-tasks"), dashTasks.filter((t) => t.status !== "done" || (t.completed_at && new Date(t.completed_at) > addDays(-7))), loadDashboard);
}

async function loadDashboard() {
  for (const id of ["#dash-upcoming", "#dash-recent", "#dash-attention", "#dash-digests"]) fill($(id), loading());
  const now = new Date();
  const endOfWeek = addDays(7 - ((now.getDay() + 6) % 7), now); // next Monday 00:00
  endOfWeek.setHours(0, 0, 0, 0);
  const [tasks, upcoming, recent, attention, digests] = await Promise.all([
    sb.from("tasks").select("*").order("position"),
    sb.from("scheduled_calls").select("*").eq("status", "scheduled").gte("starts_at", addDays(0, new Date(now - 3 * 3600e3)).toISOString())
      .lte("starts_at", addDays(14).toISOString()).order("starts_at"),
    sb.from("v_recent_notes").select("*").gte("note_date", isoDay(addDays(-14))).not("source_type", "in", "(framework,offer)").limit(12),
    sb.from("v_untagged_or_stale").select("*"),
    sb.from("digests").select("*").order("period_start", { ascending: false }).limit(4),
  ]);
  await loadProjects();
  dashTasks = must(tasks);
  const up = must(upcoming);
  const att = must(attention);
  const open = dashTasks.filter((t) => t.status !== "done");
  const overdue = open.filter((t) => t.due_date && t.due_date < today()).length;
  const thisWeek = up.filter((s) => new Date(s.starts_at) < endOfWeek).length;

  const stat = (num, lbl, cls = "", goto) =>
    h("a", { class: `stat ${cls}`, href: "#", "data-goto": goto }, h("div", { class: "num" }, num), h("div", { class: "lbl" }, lbl));
  fill($("#stats"),
    stat(open.length, "my open tasks", "", "tasks:board"),
    stat(overdue, "overdue", overdue ? "warn" : "", "tasks:list"),
    stat(att.length, "need attention", att.length ? "warn" : "", "calls:attention"),
    stat(thisWeek, "calls this week", "", "calls:upcoming"));

  // projects (only if any)
  const active = projects.filter((p) => p.status !== "done");
  $("#dash-projects-card").hidden = !active.length;
  fill($("#dash-projects"), active.map((p) => {
    const pt = dashTasks.filter((t) => t.project_id === p.id);
    const done = pt.filter((t) => t.status === "done").length;
    return h("div", { class: "project clickable", onclick: () => projectPanel(p.id) },
      h("div", { class: "title" }, p.name),
      h("div", { class: "meta" }, clientName(p.client_id) && badge(clientName(p.client_id)), badge(p.status, p.status === "active" ? "ok" : "neutral"),
        p.end_date && `ends ${fmtDate(p.end_date)}`),
      h("div", { class: "meta" }, `${pt.length - done} open · ${done} done`),
      h("div", { class: "bar" }, h("span", { style: `width:${pt.length ? Math.round((done / pt.length) * 100) : 0}%` })));
  }));

  setSeg($("#dash-task-view"), dashTaskView);
  renderDashTasks();
  fill($("#dash-upcoming"), up.length ? up.map((s) => scheduledItem(s, loadDashboard)) : empty("No calls scheduled in the next 14 days."));
  const rec = must(recent).map((n) => ({ ...n, tags: n.topic_tags }));
  fill($("#dash-recent"), rec.length ? rec.map(noteItem) : empty("No notes in the last 14 days."));
  fill($("#dash-attention"), att.length ? [att.slice(0, 6).map((n) => attentionItem(n, loadDashboard)),
    att.length > 6 ? h("div", { class: "muted small" }, `+ ${att.length - 6} more`) : null] : empty("Everything is tagged and indexed."));
  const dg = must(digests);
  fill($("#dash-digests"), dg.length ? dg.map(digestItem) : empty("No digests yet. The nightly job writes one each day."));
}

$("#run-weekly").addEventListener("click", async (e) => {
  e.target.disabled = true;
  try {
    await invoke("weekly-review", {});
    toast("Weekly review written");
    refreshTab();
  } catch (err) {
    toast(friendly(err.message));
  } finally {
    e.target.disabled = false;
  }
});

// ---------- tasks: board / calendar / list ----------
const STATUSES = [["todo", "To do"], ["in_progress", "In progress"], ["done", "Done"]];

function taskCard(t, reload) {
  const overdue = t.status !== "done" && t.due_date && t.due_date < today();
  return h("div", {
    class: `task-card${t.status === "done" ? " done" : t.status === "in_progress" ? " in_progress" : ""}`,
    draggable: "true",
    "data-id": t.id,
    ondragstart: (e) => {
      e.dataTransfer.setData("text/plain", t.id);
      e.dataTransfer.effectAllowed = "move";
      e.currentTarget.classList.add("dragging");
    },
    ondragend: (e) => e.currentTarget.classList.remove("dragging"),
    onclick: () => taskEditor(t, {}, reload),
  },
  h("div", { class: "title" }, t.title),
  h("div", { class: "meta" },
    t.due_date && badge(overdue ? `overdue · ${fmtDate(t.due_date)}` : fmtDate(t.due_date), overdue ? "bad" : "warn"),
    clientName(t.client_id) && badge(clientName(t.client_id)),
    projectName(t.project_id) && badge(projectName(t.project_id), "neutral"),
    t.source === "call" && badge("from call", "neutral")),
  t.description && h("div", { class: "excerpt clamp" }, t.description));
}

async function moveTask(id, status, position, reload) {
  const { error } = await sb.rpc("set_task_status", { p_task_id: id, p_status: status, p_position: position });
  if (error) toast(error.message);
  reload();
}

function renderBoard(box, tasks, reload) {
  const cols = STATUSES.map(([st, label]) => {
    const list = tasks.filter((t) => t.status === st).sort((a, b) => a.position - b.position);
    const body = h("div", { class: "col-body" }, list.length ? list.map((t) => taskCard(t, reload)) : h("div", { class: "empty small" }, "Drop here"));
    const col = h("div", {
      class: "col",
      ondragover: (e) => {
        e.preventDefault();
        col.classList.add("over");
      },
      ondragleave: () => col.classList.remove("over"),
      ondrop: (e) => {
        e.preventDefault();
        col.classList.remove("over");
        const id = e.dataTransfer.getData("text/plain");
        if (!id) return;
        // position: before the card dropped on (midpoint with its predecessor), else at the end
        const others = list.filter((t) => t.id !== id);
        const target = e.target.closest(".task-card");
        let pos;
        const ti = target ? others.findIndex((t) => t.id === target.dataset.id) : -1;
        if (ti >= 0) pos = ti === 0 ? others[0].position - 1 : (others[ti - 1].position + others[ti].position) / 2;
        else pos = others.length ? others[others.length - 1].position + 1 : Date.now() / 1000;
        const t = tasks.find((x) => x.id === id);
        if (t && t.status === st && t.position === pos) return;
        moveTask(id, st, pos, reload);
      },
    }, h("div", { class: "col-head" }, label, h("span", { class: "muted" }, list.length)), body);
    return col;
  });
  fill(box, h("div", { class: "board" }, cols));
}

let calMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
function renderCalendar(box, tasks, reload) {
  const first = new Date(calMonth);
  const start = addDays(-((first.getDay() + 6) % 7), first); // Monday on/before the 1st
  const byDay = new Map();
  for (const t of tasks) if (t.due_date) (byDay.get(t.due_date) ?? byDay.set(t.due_date, []).get(t.due_date)).push(t);
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = addDays(i, start);
    const key = isoDay(d);
    const items = byDay.get(key) ?? [];
    cells.push(h("div", {
      class: `cal-cell${d.getMonth() !== first.getMonth() ? " other" : ""}${key === today() ? " today" : ""}`,
      ondragover: (e) => e.preventDefault(),
      ondrop: async (e) => {
        e.preventDefault();
        const id = e.dataTransfer.getData("text/plain");
        if (!id) return;
        const { error } = await sb.from("tasks").update({ due_date: key }).eq("id", id);
        if (error) toast(error.message);
        reload();
      },
      ondblclick: (e) => e.target.classList.contains("cal-cell") && taskEditor(null, { due_date: key }, reload),
    },
    h("div", { class: "cal-day" }, d.getDate()),
    items.map((t) => h("div", {
      class: `cal-task${t.status === "done" ? " done" : ""}${t.status !== "done" && key < today() ? " overdue" : ""}`,
      draggable: "true",
      title: t.title,
      ondragstart: (e) => e.dataTransfer.setData("text/plain", t.id),
      onclick: () => taskEditor(t, {}, reload),
    }, t.title))));
  }
  const nav = (n) => () => {
    calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + n, 1);
    renderCalendar(box, tasks, reload);
  };
  const undated = tasks.filter((t) => !t.due_date).length;
  fill(box,
    h("div", { class: "cal-nav" },
      h("button", { class: "ghost small-btn", onclick: nav(-1) }, "‹"),
      h("strong", {}, calMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" })),
      h("button", { class: "ghost small-btn", onclick: nav(1) }, "›"),
      h("button", { class: "ghost small-btn", onclick: () => ((calMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1)), renderCalendar(box, tasks, reload)) }, "Today"),
      h("span", { class: "muted small" }, undated ? `${undated} task(s) without a due date are not shown · double-click a day to add` : "double-click a day to add a task")),
    h("div", { class: "cal-grid" }, ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => h("div", { class: "cal-head" }, d)), cells));
}

function renderList(box, tasks, reload) {
  const sorted = [...tasks].sort((a, b) =>
    (a.status === "done") - (b.status === "done") || (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || a.position - b.position);
  fill(box, sorted.length
    ? h("div", { class: "list" }, sorted.map((t) =>
      h("div", { class: "item" },
        h("input", {
          type: "checkbox",
          checked: t.status === "done",
          title: "Done",
          onchange: (e) => moveTask(t.id, e.target.checked ? "done" : "todo", null, reload),
        }),
        h("div", { class: "main clickable", onclick: () => taskEditor(t, {}, reload) },
          h("div", { class: `title${t.status === "done" ? " struck" : ""}` }, t.title),
          h("div", { class: "meta" }, badge(STATUSES.find((s) => s[0] === t.status)[1], "neutral"),
            t.due_date && badge(fmtDate(t.due_date), t.status !== "done" && t.due_date < today() ? "bad" : "warn"),
            clientName(t.client_id) && badge(clientName(t.client_id)), projectName(t.project_id) && badge(projectName(t.project_id), "neutral")),
          t.description && h("div", { class: "excerpt clamp" }, t.description)))))
    : empty("No tasks match."));
}

function taskEditor(t, defaults, reload) {
  const v = { status: "todo", ...defaults, ...(t ?? {}) };
  const clientSel = select("te-client", clientOptions(), v.client_id);
  const projectSel = select("te-project", projectOptions(v.client_id), v.project_id);
  clientSel.addEventListener("change", () => {
    const cur = projectSel.value;
    fill(projectSel, projectOptions(clientSel.value).map(([id, n]) => h("option", { value: id }, n)));
    projectSel.value = projectOptions(clientSel.value).some(([id]) => id === cur) ? cur : "";
  });
  projectSel.addEventListener("change", () => {
    const p = projects.find((x) => x.id === projectSel.value);
    if (p?.client_id && !clientSel.value) clientSel.value = p.client_id;
  });
  const form = h("form", { class: "stack" },
    h("h2", {}, t ? "Edit task" : "New task"),
    field("Title", input("te-title", { required: true, value: v.title ?? "", maxlength: 300 })),
    h("div", { class: "row" },
      field("Status", select("te-status", STATUSES, v.status)),
      field("Due date", input("te-due", { type: "date", value: v.due_date ?? "" }))),
    h("div", { class: "row" }, field("Client", clientSel, "grow"), field("Project", projectSel, "grow")),
    field("Description", h("textarea", { id: "te-desc", rows: 5 }, v.description ?? "")),
    t?.source === "call" && h("p", { class: "muted small" }, "From a call's action items. Marking it done also ticks the item in the call."),
    h("div", { class: "row" }, h("button", { class: "primary" }, t ? "Save" : "Create task"), h("span", { id: "te-status-msg", class: "muted small" })));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = submitBtn(e);
    btn.disabled = true;
    const row = {
      title: $("#te-title").value.trim(),
      description: $("#te-desc").value.trim() || null,
      due_date: $("#te-due").value || null,
      client_id: clientSel.value || null,
      project_id: projectSel.value || null,
    };
    const status = $("#te-status").value;
    try {
      if (t) {
        must(await sb.from("tasks").update(row).eq("id", t.id));
        if (status !== t.status) must(await sb.rpc("set_task_status", { p_task_id: t.id, p_status: status }));
      } else {
        must(await sb.from("tasks").insert({ ...row, status, completed_at: status === "done" ? new Date().toISOString() : null }));
      }
      toast(t ? "Task saved" : "Task created");
      closeDrawer();
      reload();
    } catch (err) {
      btn.disabled = false;
      $("#te-status-msg").textContent = err.message;
    }
  });
  openDrawer(form);
  $("#te-title").focus();
}

let taskView = "timeline";
let tasksCache = [];
$("#new-project").addEventListener("click", () => projectForm(null, $("#task-f-client").value || null, loadTasksTab));
bindSeg($("#task-view"), (v) => {
  taskView = v;
  renderTasksTab();
});
for (const id of ["#task-f-client", "#task-f-project", "#task-f-done"]) $(id).addEventListener("change", renderTasksTab);
$("#new-task").addEventListener("click", () => taskEditor(null, { client_id: $("#task-f-client").value || null, project_id: $("#task-f-project").value || null }, loadTasksTab));

function renderTasksTab() {
  const c = $("#task-f-client").value;
  const p = $("#task-f-project").value;
  const showDone = $("#task-f-done").checked;
  const list = tasksCache.filter((t) => (!c || t.client_id === c) && (!p || t.project_id === p));
  const box = $("#tasks-view");
  setSeg($("#task-view"), taskView);
  if (taskView === "timeline") {
    const ps = projects.filter((x) => (!c || x.client_id === c) && (!p || x.id === p) && (showDone || x.status !== "done"));
    renderGantt(box, ps, tasksCache);
  } else if (taskView === "calendar") renderCalendar(box, showDone ? list : list.filter((t) => t.status !== "done"), loadTasksTab);
  else if (taskView === "list") renderList(box, showDone ? list : list.filter((t) => t.status !== "done"), loadTasksTab);
  else renderBoard(box, showDone ? list : list.filter((t) => t.status !== "done" || (t.completed_at && new Date(t.completed_at) > addDays(-7))), loadTasksTab);
}

// ---- Gantt (projects timeline): plain divs, positions in % of the visible range ----
let ganttStart = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1);
let ganttMonths = 6;
const dayMs = 86400e3;
const parseDay = (d) => new Date(`${d}T00:00:00`);

function renderGantt(box, ps, tasks) {
  const start = ganttStart;
  const end = new Date(start.getFullYear(), start.getMonth() + ganttMonths, 1);
  const span = end - start;
  const pct = (d) => ((d - start) / span) * 100;
  const clamp = (x) => Math.max(0, Math.min(100, x));
  const months = Array.from({ length: ganttMonths }, (_, i) => new Date(start.getFullYear(), start.getMonth() + i, 1));
  const todayPct = pct(parseDay(today()));
  const todayLine = todayPct >= 0 && todayPct <= 100 ? h("div", { class: "g-today", style: `left:${todayPct}%` }) : null;
  const dated = ps.filter((p) => p.start_date && p.end_date);
  const undated = ps.filter((p) => !(p.start_date && p.end_date));

  const rows = dated.map((p) => {
    const s = parseDay(p.start_date), e = new Date(parseDay(p.end_date).getTime() + dayMs);
    const l = clamp(pct(s)), r = clamp(pct(e));
    const visible = r > l;
    const pt = tasks.filter((t) => t.project_id === p.id);
    const done = pt.filter((t) => t.status === "done").length;
    const dots = pt.filter((t) => t.due_date).map((t) => {
      const x = pct(new Date(parseDay(t.due_date).getTime() + dayMs / 2));
      return x >= 0 && x <= 100
        ? h("span", {
          class: `g-dot ${t.status === "done" ? "done" : t.due_date < today() ? "overdue" : ""}`,
          style: `left:${x}%`,
          title: `${t.title} · due ${fmtDate(t.due_date)}`,
          onclick: (ev) => (ev.stopPropagation(), taskEditor(t, {}, loadTasksTab)),
        })
        : null;
    });
    return h("div", { class: "g-row" },
      h("div", { class: "g-label clickable", onclick: () => projectPanel(p.id) },
        h("div", { class: "title" }, p.name),
        h("div", { class: "muted small" }, `${fmtDate(p.start_date)} → ${fmtDate(p.end_date)} · ${done}/${pt.length} done`)),
      h("div", { class: "g-track" },
        months.map((m) => h("div", { class: "g-month-line", style: `left:${pct(m)}%` })),
        todayLine?.cloneNode(),
        visible
          ? h("div", {
            class: `g-bar ${p.status}`,
            style: `left:${l}%;width:${r - l}%`,
            title: `${p.name}: ${fmtDate(p.start_date)} → ${fmtDate(p.end_date)}`,
            onclick: () => projectPanel(p.id),
          }, h("span", {}, clientName(p.client_id) ?? p.name))
          : h("div", { class: "muted small g-out" }, s >= end ? "starts later →" : "← ended earlier"),
        dots));
  });

  const nav = (n) => () => {
    ganttStart = new Date(ganttStart.getFullYear(), ganttStart.getMonth() + n, 1);
    renderGantt(box, ps, tasks);
  };
  fill(box,
    h("div", { class: "cal-nav" },
      h("button", { class: "ghost small-btn", onclick: nav(-1) }, "‹"),
      h("strong", {}, `${months[0].toLocaleDateString(undefined, { month: "short", year: "numeric" })} – ${months.at(-1).toLocaleDateString(undefined, { month: "short", year: "numeric" })}`),
      h("button", { class: "ghost small-btn", onclick: nav(1) }, "›"),
      h("button", { class: "ghost small-btn", onclick: () => ((ganttStart = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1)), renderGantt(box, ps, tasks)) }, "Today"),
      h("div", { class: "seg" }, [3, 6, 12].map((n) => h("button", {
        class: n === ganttMonths ? "on" : "",
        onclick: () => ((ganttMonths = n), renderGantt(box, ps, tasks)),
      }, `${n} mo`))),
      h("span", { class: "muted small" }, "dots = task due dates · click a bar to open the project")),
    dated.length
      ? h("div", { class: "gantt" },
        h("div", { class: "g-row g-head" },
          h("div", { class: "g-label muted small" }, "Project"),
          h("div", { class: "g-track" }, months.map((m) =>
            h("div", { class: "g-month", style: `left:${pct(m)}%;width:${pct(new Date(m.getFullYear(), m.getMonth() + 1, 1)) - pct(m)}%` },
              m.toLocaleDateString(undefined, { month: "short" }))), todayLine)),
        rows)
      : empty("No projects with start and end dates yet."),
    undated.length
      ? h("div", { class: "section" }, h("h3", {}, "Projects without dates"),
        h("div", { class: "list" }, undated.map((p) =>
          h("div", { class: "item" }, h("div", { class: "main" },
            h("div", { class: "title", onclick: () => projectPanel(p.id) }, p.name),
            h("div", { class: "meta" }, clientName(p.client_id) && badge(clientName(p.client_id)), badge(p.status, "neutral"),
              link("set dates", () => projectForm(p, p.client_id, loadTasksTab))))))))
      : null);
}

// ---- Project panel (drawer): details, progress, linked tasks ----
async function projectPanel(id) {
  openDrawer(loading());
  try {
    await loadProjects();
    const p = projects.find((x) => x.id === id);
    if (!p) throw new Error("Project not found");
    const all = must(await sb.from("tasks").select("*").order("position"));
    const pt = all.filter((t) => t.project_id === id)
      .sort((a, b) => (a.status === "done") - (b.status === "done") || (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
    const unlinked = all.filter((t) => !t.project_id && t.status !== "done");
    const done = pt.filter((t) => t.status === "done").length;
    const reopen = () => {
      projectPanel(id);
      refreshTab();
    };
    const linkSel = h("select", {}, h("option", { value: "" }, "Choose a task…"), unlinked.map((t) => h("option", { value: t.id }, t.title)));
    fill($("#drawer-body"),
      h("h2", {}, p.name),
      h("div", { class: "meta", style: "margin-top:6px" },
        clientName(p.client_id) && badge(clientName(p.client_id)), badge(p.status, p.status === "active" ? "ok" : "neutral"),
        (p.start_date || p.end_date) && `${fmtDate(p.start_date) || "…"} → ${fmtDate(p.end_date) || "…"}`),
      p.description && h("p", { class: "muted" }, p.description),
      h("div", { class: "row" }, h("button", { class: "ghost small-btn", onclick: () => projectForm(p, p.client_id, reopen) }, "Edit project")),
      h("div", { class: "section" },
        h("div", { class: "meta" }, `${done} of ${pt.length} task(s) done`),
        h("div", { class: "bar" }, h("span", { style: `width:${pt.length ? Math.round((done / pt.length) * 100) : 0}%` }))),
      h("div", { class: "section" },
        h("div", { class: "card-head" }, h("h3", {}, "Tasks"),
          h("button", { class: "primary small-btn", onclick: () => taskEditor(null, { project_id: p.id, client_id: p.client_id }, reopen) }, "+ Add task")),
        pt.length
          ? h("div", { class: "list" }, pt.map((t) =>
            h("div", { class: "item" },
              h("select", {
                class: "status-sel",
                onchange: async (e) => {
                  const { error } = await sb.rpc("set_task_status", { p_task_id: t.id, p_status: e.target.value });
                  if (error) toast(error.message);
                  reopen();
                },
              }, STATUSES.map(([v, n]) => h("option", { value: v, selected: v === t.status }, n))),
              h("div", { class: "main clickable", onclick: () => taskEditor(t, {}, reopen) },
                h("div", { class: `title${t.status === "done" ? " struck" : ""}` }, t.title),
                h("div", { class: "meta" },
                  t.due_date && badge(fmtDate(t.due_date), t.status !== "done" && t.due_date < today() ? "bad" : "warn"),
                  t.source === "call" && badge("from call", "neutral")),
                t.description && h("div", { class: "excerpt clamp" }, t.description)))))
          : empty("No tasks linked yet."),
        h("div", { class: "row", style: "margin-top:10px" },
          h("label", { class: "grow" }, "Link existing task", linkSel),
          h("button", {
            class: "ghost small-btn",
            onclick: async () => {
              const t = unlinked.find((x) => x.id === linkSel.value);
              if (!t) return toast("Choose a task first");
              const row = { project_id: p.id };
              if (!t.client_id && p.client_id) row.client_id = p.client_id;
              const { error } = await sb.from("tasks").update(row).eq("id", t.id);
              if (error) return toast(error.message);
              toast("Task linked");
              reopen();
            },
          }, "Link"))));
  } catch (e) {
    fill($("#drawer-body"), h("p", { class: "error" }, e.message));
  }
}

async function loadTasksTab() {
  fill($("#tasks-view"), loading());
  const [tasks, items] = await Promise.all([
    sb.from("tasks").select("*").order("position"),
    sb.from("v_open_action_items").select("*").eq("is_mine", false).limit(100),
    loadProjects(),
  ]);
  tasksCache = must(tasks);
  renderTasksTab();
  const others = must(items);
  $("#others-head").textContent = `Action items owned by others (${others.length})`;
  $("#others-wrap").hidden = !others.length;
  fill($("#others-items"), others.map((a) =>
    h("div", { class: "item" }, h("div", { class: "main" },
      h("div", {}, a.text),
      h("div", { class: "meta" }, a.owner && h("span", {}, a.owner),
        a.due_date ? badge(`due ${fmtDate(a.due_date)}`, a.overdue ? "bad" : "warn") : a.due_raw ? badge(a.due_raw, "neutral") : null,
        a.client_name && badge(a.client_name),
        a.note_title && link(a.note_title, () => openNote(a.note_id)),
        a.source_url && extLink(a.source_url, "▶ recording"))))));
}

// ---------- calls & notes ----------
let callsSub = "upcoming";
bindSeg($("#calls-sub"), (v) => {
  callsSub = v;
  loadCalls();
});

async function loadCalls() {
  setSeg($("#calls-sub"), callsSub);
  const panes = { upcoming: "#calls-pane-upcoming", calls: "#calls-pane-calls", record: "#capture-form", attention: "#calls-pane-attention", digests: "#calls-pane-digests" };
  for (const [k, sel] of Object.entries(panes)) $(sel).hidden = k !== callsSub;
  if (callsSub === "record") {
    if (!$("#cap-date").value) $("#cap-date").value = today();
    return $("#cap-content").focus();
  }
  if (callsSub === "attention") return loadAttention();
  if (callsSub === "digests") return loadDigests();
  if (callsSub === "calls") return loadCallNotes();
  fill($("#calls-upcoming"), loading());
  const ups = must(await sb.from("scheduled_calls").select("*").eq("status", "scheduled")
    .gte("starts_at", new Date(Date.now() - 3 * 3600e3).toISOString()).order("starts_at"));
  fill($("#calls-upcoming"), ups.length ? ups.map((s) => scheduledItem(s, loadCalls)) : empty("Nothing scheduled. Use “+ Schedule a call”."));
}

$("#notes-filter").addEventListener("change", () => loadCallNotes());
$("#notes-filter").addEventListener("submit", (e) => (e.preventDefault(), loadCallNotes()));

// One list: recorded calls (with attendees + recording) and manual call / meeting notes. Newest first.
async function loadCallNotes() {
  const tagSel = $("#nf-tag");
  if (tagSel.options.length <= 1) {
    const tags = must(await sb.from("tags").select("id, name, kind").in("kind", ["topic", "custom", "date"]).order("kind").order("name"));
    fill(tagSel, h("option", { value: "" }, "All tags"), tags.map((t) => h("option", { value: t.id }, `${t.kind}: ${t.name}`)));
  }
  const out = $("#notes-list");
  fill(out, loading());
  let q = sb.from("notes")
    .select("id, title, summary, note_date, client_id, sources!inner(type, url, origin, occurred_at), calls(attendees), note_tags(tags(name, kind))")
    .in("sources.type", ["call", "meeting_note"])
    .order("note_date", { ascending: false }).limit(300);
  const c = $("#nf-client").value, tag = $("#nf-tag").value, from = $("#nf-from").value, to = $("#nf-to").value;
  if (c) q = q.eq("client_id", c);
  if (from) q = q.gte("note_date", from);
  if (to) q = q.lte("note_date", to);
  if (tag) {
    const ids = must(await sb.from("note_tags").select("note_id").eq("tag_id", tag)).map((r) => r.note_id);
    q = q.in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
  }
  const rows = must(await q);
  const recorded = rows.filter((n) => n.calls?.length).length;
  $("#notes-count").textContent = `${rows.length} item(s) · ${recorded} recorded call(s)`;
  fill(out, rows.length
    ? rows.map((n) => {
      const attendees = (n.calls?.[0]?.attendees ?? []).map((a) => a.name || a.email).filter(Boolean);
      const topics = (n.note_tags ?? []).filter((x) => x.tags?.kind === "topic").map((x) => x.tags.name);
      return h("div", { class: "item" }, h("div", { class: "main" },
        h("div", { class: "title", onclick: () => openNote(n.id) }, n.title),
        h("div", { class: "meta" }, fmtDate(n.sources?.occurred_at ?? n.note_date),
          badge(n.calls?.length ? "recorded call" : n.sources.type.replace("_", " "), "neutral"),
          clientName(n.client_id) && badge(clientName(n.client_id)), extLink(n.sources?.url, "▶ recording")),
        attendees.length ? h("div", { class: "meta" }, "With: ", attendees.join(", ")) : null,
        n.summary && h("div", { class: "excerpt clamp" }, n.summary),
        topics.length ? h("div", { class: "tagrow" }, topics.map((t) => badge(t))) : null));
    })
    : empty("No calls or notes match these filters."));
}

$("#new-call").addEventListener("click", () => scheduleForm(null, loadCalls));

function scheduleForm(s, reload) {
  const v = s ?? { duration_min: 30 };
  const local = v.starts_at ? (() => {
    const d = new Date(v.starts_at);
    return `${isoDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  })() : "";
  const form = h("form", { class: "stack" },
    h("h2", {}, s ? "Edit scheduled call" : "Schedule a call"),
    field("Title", input("sc-title", { required: true, value: v.title ?? "", placeholder: "e.g. Northwind pricing follow-up" })),
    h("div", { class: "row" },
      field("Starts", input("sc-start", { type: "datetime-local", required: true, value: local })),
      field("Minutes", input("sc-dur", { type: "number", min: 5, max: 600, value: v.duration_min }))),
    field("Client", select("sc-client", clientOptions(), v.client_id)),
    field("Meeting link", input("sc-url", { type: "url", value: v.meeting_url ?? "", placeholder: "https://…" })),
    field("Agenda", h("textarea", { id: "sc-agenda", rows: 4 }, v.agenda ?? "")),
    h("p", { class: "muted small" }, "When the recording arrives (same client, within ±3 hours) this call is marked done and linked automatically."),
    h("div", { class: "row" }, h("button", { class: "primary" }, "Save"), h("span", { id: "sc-msg", class: "muted small" })));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = submitBtn(e);
    btn.disabled = true;
    const row = {
      title: $("#sc-title").value.trim(),
      starts_at: new Date($("#sc-start").value).toISOString(),
      duration_min: Number($("#sc-dur").value) || 30,
      client_id: $("#sc-client").value || null,
      meeting_url: $("#sc-url").value.trim() || null,
      agenda: $("#sc-agenda").value.trim() || null,
    };
    try {
      must(s ? await sb.from("scheduled_calls").update(row).eq("id", s.id) : await sb.from("scheduled_calls").insert(row));
      toast("Call saved");
      closeDrawer();
      reload();
    } catch (err) {
      btn.disabled = false;
      $("#sc-msg").textContent = err.message;
    }
  });
  openDrawer(form);
}

$("#capture-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = submitBtn(e);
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
      await loadClients();
      loadCalls();
    }
  } catch (err) {
    status.textContent = friendly(err.message);
  } finally {
    btn.disabled = false;
  }
});

async function loadAttention() {
  fill($("#attention-list"), loading());
  const att = must(await sb.from("v_untagged_or_stale").select("*"));
  fill($("#attention-list"), att.length ? att.map((n) => attentionItem(n, loadAttention)) : empty("Everything is tagged and indexed."));
}

async function loadDigests() {
  fill($("#digests-list"), loading());
  const dg = must(await sb.from("digests").select("*").order("period_start", { ascending: false }).limit(200));
  fill($("#digests-list"), dg.length ? dg.map(digestItem) : empty("No digests yet."));
}

// ---------- ask ----------
$("#ask-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const out = $("#ask-result");
  const btn = submitBtn(e);
  btn.disabled = true;
  fill(out, h("div", { class: "card" }, h("div", { class: "spinner" }, "Thinking… (searching your notes, then asking Claude)")));
  const body = { question: $("#ask-q").value.trim() };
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
    fill(out,
      h("div", { class: "card" },
        h("div", { class: "answer" }, parts),
        r.citations?.length
          ? h("div", { class: "section" }, h("h3", {}, "Sources"),
            h("div", { class: "list" }, r.citations.map((c) =>
              h("div", { class: "item" },
                h("span", { class: "cite" }, c.ref),
                h("div", { class: "main" },
                  h("div", { class: "title", onclick: () => openNote(c.note_id) }, c.title),
                  h("div", { class: "meta" }, fmtDate(c.date), typeBadge(c.source_type), extLink(c.url)))))))
          : null));
  } catch (err) {
    fill(out, h("div", { class: "notice" }, friendly(err.message)));
  } finally {
    btn.disabled = false;
  }
});

// ---------- clients + projects ----------
async function loadClientsTab() {
  await Promise.all([loadClients(), loadProjects()]);
  fill($("#client-list"),
    clients.length
      ? clients.map((c) =>
        h("div", { class: "item" },
          h("div", { class: "main" },
            h("div", { class: "title", onclick: () => showClient(c.id) }, c.name),
            h("div", { class: "meta" }, c.company, badge(c.status, c.status === "active" ? "ok" : "neutral"),
              projects.some((p) => p.client_id === c.id) && badge(`${projects.filter((p) => p.client_id === c.id).length} project(s)`, "neutral")))))
      : empty("No clients yet. They're created when you record a note with a client name."));
}

async function runBrief(box, clientId, withAi) {
  fill(box, h("div", { class: "spinner" }, withAi ? "Building brief (data + AI summary)…" : "Building brief…"));
  try {
    renderBrief(box, await invoke("pre-call-brief", { client_id: clientId, include_brief: withAi }));
  } catch (err) {
    fill(box, h("div", { class: "notice" }, friendly(err.message)));
  }
}

function briefInDrawer(clientId, title) {
  const box = h("div", {});
  openDrawer(h("h2", {}, `Pre-call brief: ${clientName(clientId) ?? ""}`), title && h("div", { class: "muted" }, title), box);
  runBrief(box, clientId, true);
}

async function showClient(id) {
  const c = clients.find((x) => x.id === id);
  const box = $("#client-detail");
  const briefBox = h("div", {});
  const timeline = h("div", { class: "list" }, loading());
  const projBox = h("div", { class: "list" });
  const aiChk = h("input", { type: "checkbox", id: "brief-ai", checked: true });
  const reloadClient = async () => {
    await loadProjects();
    renderProjects();
  };
  const renderProjects = async () => {
    const ps = projects.filter((p) => p.client_id === id);
    const counts = ps.length ? must(await sb.from("tasks").select("project_id, status").in("project_id", ps.map((p) => p.id))) : [];
    fill(projBox, ps.length
      ? ps.map((p) => {
        const pt = counts.filter((t) => t.project_id === p.id);
        const open = pt.filter((t) => t.status !== "done").length;
        return h("div", { class: "item" }, h("div", { class: "main" },
          h("div", { class: "title", onclick: () => projectPanel(p.id) }, p.name),
          h("div", { class: "meta" }, badge(p.status, p.status === "active" ? "ok" : "neutral"),
            (p.start_date || p.end_date) && `${fmtDate(p.start_date) || "…"} → ${fmtDate(p.end_date) || "…"}`,
            `${open} open / ${pt.length} task(s)`,
            link("Tasks", () => {
              $("#task-f-client").value = "";
              $("#task-f-project").value = p.id;
              showTab("tasks");
            })),
          p.description && h("div", { class: "excerpt clamp" }, p.description)));
      })
      : empty("No projects for this client."));
  };
  fill(box,
    h("h2", {}, c.name),
    h("div", { class: "meta" }, c.company, c.industry, badge(c.status, c.status === "active" ? "ok" : "neutral")),
    c.notes && h("p", { class: "muted" }, c.notes),
    h("div", { class: "row" },
      h("button", { class: "primary", onclick: async (e) => {
        e.target.disabled = true;
        await runBrief(briefBox, id, aiChk.checked);
        e.target.disabled = false;
      } }, "Pre-call brief"),
      h("label", { class: "check" }, aiChk, " Include AI summary")),
    briefBox,
    h("div", { class: "section" },
      h("div", { class: "card-head" }, h("h3", {}, "Projects"), h("button", { class: "ghost small-btn", onclick: () => projectForm(null, id, reloadClient) }, "+ New project")),
      projBox),
    h("div", { class: "section" }, h("h3", {}, "Timeline"), timeline));
  renderProjects();
  const rows = must(await sb.from("v_client_timeline").select("*").eq("client_id", id).limit(100));
  fill(timeline,
    rows.length
      ? rows.map((r) =>
        h("div", { class: "item" },
          h("div", { class: "main" },
            h("div", { class: "title", onclick: () => r.note_id && openNote(r.note_id) }, r.title),
            h("div", { class: "meta" }, fmtDate(r.event_date), badge(r.event_type === "framework_applied" ? "framework applied" : r.source_type, "neutral"), extLink(r.source_url)),
            r.summary && h("div", { class: "excerpt clamp" }, r.summary))))
      : empty("Nothing yet for this client."));
}

function projectForm(p, clientId, reload) {
  const v = p ?? { status: "active", client_id: clientId };
  const form = h("form", { class: "stack" },
    h("h2", {}, p ? "Edit project" : "New project"),
    field("Name", input("pf-name", { required: true, value: v.name ?? "" })),
    h("div", { class: "row" },
      field("Client", select("pf-client", clientOptions(), v.client_id), "grow"),
      field("Status", select("pf-status", [["active", "Active"], ["paused", "Paused"], ["done", "Done"]], v.status))),
    h("div", { class: "row" },
      field("Start", input("pf-start", { type: "date", value: v.start_date ?? "" })),
      field("End", input("pf-end", { type: "date", value: v.end_date ?? "" }))),
    field("Description", h("textarea", { id: "pf-desc", rows: 4 }, v.description ?? "")),
    h("div", { class: "row" }, h("button", { class: "primary" }, "Save"), h("span", { id: "pf-msg", class: "muted small" })));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = submitBtn(e);
    btn.disabled = true;
    const row = {
      name: $("#pf-name").value.trim(),
      client_id: $("#pf-client").value || null,
      status: $("#pf-status").value,
      start_date: $("#pf-start").value || null,
      end_date: $("#pf-end").value || null,
      description: $("#pf-desc").value.trim() || null,
    };
    try {
      must(p ? await sb.from("projects").update(row).eq("id", p.id) : await sb.from("projects").insert(row));
      toast("Project saved");
      closeDrawer();
      await loadProjects();
      reload();
    } catch (err) {
      btn.disabled = false;
      $("#pf-msg").textContent = err.message;
    }
  });
  openDrawer(form);
}

function renderBrief(box, b) {
  const sec = (title, items, render) =>
    h("div", { class: "section" }, h("h3", {}, title), items?.length ? h("div", { class: "list" }, items.map(render)) : empty("None."));
  fill(box,
    b.brief?.text && h("div", { class: "section card" }, h("h3", {}, "AI brief"), h("div", { class: "answer" }, b.brief.text)),
    b.brief_note && h("div", { class: "notice" }, friendly(b.brief_note), " The data below is complete."),
    sec("Open action items", b.open_action_items, (a) =>
      h("div", { class: "item" }, h("div", { class: "main" }, h("div", {}, a.text),
        h("div", { class: "meta" }, a.owner, a.overdue ? badge("overdue", "bad") : a.due ? badge(`due ${a.due}`, "warn") : null,
          link(a.title, () => openNote(a.note_id)))))),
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
        r.use_when && h("div", { class: "excerpt" }, `Use when: ${r.use_when}`)))));
}

// ---------- library ----------
let offersCache = [];
let frameworksCache = [];
const aiSummaryBlock = (x) =>
  x.ai_summary
    ? h("div", { class: "ai-summary" }, h("span", { class: "badge" }, "AI summary"), " ", x.ai_summary)
    : h("div", { class: "muted small" }, "AI summary pending: needs Anthropic credits");

async function loadLibrary() {
  fill($("#frameworks"), loading());
  fill($("#offers"), loading());
  const [fw, of, us] = await Promise.all([
    sb.from("frameworks").select("id, name, description, ai_summary, use_when, body, note_id, framework_offers(offer_id)").order("name"),
    sb.from("offers").select("id, name, description, ai_summary, price_range, ideal_client, deliverables, note_id").order("name"),
    sb.from("v_frameworks_library").select("framework_id, usage_count, last_used"),
  ]);
  const usage = new Map(must(us).map((u) => [u.framework_id, u]));
  frameworksCache = must(fw);
  offersCache = must(of);
  const offerName = (id) => offersCache.find((o) => o.id === id)?.name;
  fill($("#frameworks"),
    frameworksCache.length
      ? frameworksCache.map((f) =>
        h("div", { class: "item" },
          h("button", { class: "ghost small-btn", onclick: () => libraryForm("framework", f) }, "Edit"),
          h("div", { class: "main" },
            h("div", { class: "title", onclick: () => openLibraryItem("framework", f.note_id) }, f.name),
            h("div", { class: "meta" }, `used ${usage.get(f.id)?.usage_count ?? 0}×`, usage.get(f.id)?.last_used && `last ${fmtDate(usage.get(f.id).last_used)}`,
              (f.framework_offers ?? []).map((x) => badge(offerName(x.offer_id)))),
            f.description && h("div", { class: "excerpt clamp" }, f.description),
            aiSummaryBlock(f))))
      : empty("No frameworks yet. Use “+ Add framework”."));
  fill($("#offers"),
    offersCache.length
      ? offersCache.map((o) =>
        h("div", { class: "item" },
          h("button", { class: "ghost small-btn", onclick: () => libraryForm("offer", o) }, "Edit"),
          h("div", { class: "main" },
            h("div", { class: "title", onclick: () => openLibraryItem("offer", o.note_id) }, o.name),
            h("div", { class: "meta" }, o.price_range && badge(o.price_range, "neutral")),
            o.description && h("div", { class: "excerpt clamp" }, o.description),
            aiSummaryBlock(o))))
      : empty("No offers yet. Use “+ Add offer”."));
}
$("#add-framework").addEventListener("click", () => libraryForm("framework", null));
$("#add-offer").addEventListener("click", () => libraryForm("offer", null));

// Read-only view of a framework / offer (also what search results and Ask citations open).
async function openLibraryItem(kind, noteId) {
  openDrawer(loading());
  try {
    const isFw = kind === "framework";
    const x = must(await sb.from(isFw ? "frameworks" : "offers")
      .select(isFw ? "*, framework_offers(offers(name))" : "*, framework_offers(frameworks(name))").eq("note_id", noteId).single());
    const sec = (t, v) => (v ? h("div", { class: "section" }, h("h3", {}, t), h("div", { class: "note-body" }, v)) : null);
    const links = (x.framework_offers ?? []).map((l) => (isFw ? l.offers?.name : l.frameworks?.name)).filter(Boolean);
    fill($("#drawer-body"),
      h("h2", {}, x.name),
      h("div", { class: "meta", style: "margin-top:6px" }, badge(kind), x.price_range && badge(x.price_range, "neutral"), links.map((n) => badge(n, "neutral"))),
      h("div", { class: "section" }, h("h3", {}, "Description"), h("div", { class: "excerpt" }, x.description ?? "")),
      h("div", { class: "section" }, aiSummaryBlock(x)),
      isFw ? [sec("Use when", x.use_when), sec("Steps", x.body)]
        : [sec("Ideal client", x.ideal_client), x.deliverables?.length ? h("div", { class: "section" }, h("h3", {}, "Deliverables"), h("ul", { class: "plain" }, x.deliverables.map((d) => h("li", {}, d)))) : null],
      h("div", { class: "row section" }, h("button", {
        class: "ghost small-btn",
        onclick: async () => {
          if (!offersCache.length && isFw) await loadLibrary();
          libraryForm(kind, isFw ? { ...x, framework_offers: (frameworksCache.find((f) => f.id === x.id)?.framework_offers ?? []) } : x);
        },
      }, "Edit")));
  } catch (e) {
    fill($("#drawer-body"), h("p", { class: "error" }, e.message));
  }
}

// Add/edit goes through ingest (secret scan, chunks, embeddings). Edits re-ingest with the item's
// existing origin + external_id, so the same note/row is updated in place.
function libraryForm(kind, item) {
  const isFw = kind === "framework";
  const v = item ?? {};
  const linked = new Set((v.framework_offers ?? []).map((x) => x.offer_id));
  const ta = (id, label, val, rows = 3) => field(label, h("textarea", { id, rows }, val ?? ""));
  const form = h("form", { class: "stack" },
    h("h2", {}, `${item ? "Edit" : "Add"} ${kind}`),
    field("Name", input("lf-name", { required: true, value: v.name ?? "", maxlength: 200 })),
    field("Description", h("textarea", { id: "lf-desc", rows: 4, required: true }, v.description ?? "")),
    isFw
      ? [ta("lf-use", "Use when", v.use_when, 2), ta("lf-body", "Steps / body", v.body, 8),
        h("fieldset", { class: "multi" }, h("legend", {}, "Linked offers"),
          offersCache.length
            ? offersCache.map((o) => h("label", { class: "check" }, h("input", { type: "checkbox", name: "lf-offer", value: o.id, checked: linked.has(o.id) }), ` ${o.name}`))
            : h("span", { class: "muted small" }, "No offers yet."))]
      : [field("Price range", input("lf-price", { value: v.price_range ?? "", placeholder: "e.g. €5–10k" })),
        ta("lf-ideal", "Ideal client", v.ideal_client, 2),
        ta("lf-deliv", "Deliverables (one per line)", (v.deliverables ?? []).join("\n"), 4)],
    h("p", { class: "muted small" }, "Saved through ingest: secrets are redacted and the item becomes searchable."),
    h("div", { class: "row" }, h("button", { class: "primary" }, "Save"), h("span", { id: "lf-msg", class: "muted small" })));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = submitBtn(e);
    btn.disabled = true;
    const msg = $("#lf-msg");
    msg.textContent = "Saving…";
    const val = (id) => $(id)?.value.trim() ?? "";
    const name = val("#lf-name");
    const library = isFw
      ? { name, description: val("#lf-desc"), use_when: val("#lf-use"), body: val("#lf-body") }
      : { name, description: val("#lf-desc"), price_range: val("#lf-price"), ideal_client: val("#lf-ideal"),
        deliverables: val("#lf-deliv").split("\n").map((s) => s.trim()).filter(Boolean) };
    const content = isFw
      ? [name, library.description, library.use_when && `Use when: ${library.use_when}`, library.body].filter(Boolean).join("\n\n")
      : [name, library.description, library.price_range && `Price range: ${library.price_range}`,
        library.ideal_client && `Ideal client: ${library.ideal_client}`,
        library.deliverables.length && `Deliverables:\n${library.deliverables.map((d) => `- ${d}`).join("\n")}`].filter(Boolean).join("\n\n");
    try {
      let origin = "manual", external_id = `ui-${kind}-${crypto.randomUUID()}`;
      if (item?.note_id) {
        const n = must(await sb.from("notes").select("sources(origin, external_id)").eq("id", item.note_id).single());
        if (n.sources?.external_id) ({ origin, external_id } = n.sources);
      }
      const r = await invoke("ingest", { type: kind, origin, external_id, title: name, content, library });
      if (isFw && r.note_id) {
        const fwRow = must(await sb.from("frameworks").select("id").eq("note_id", r.note_id).single());
        const want = new Set([...form.querySelectorAll("input[name=lf-offer]:checked")].map((x) => x.value));
        const have = new Set(must(await sb.from("framework_offers").select("offer_id").eq("framework_id", fwRow.id)).map((x) => x.offer_id));
        const add = [...want].filter((x) => !have.has(x)).map((offer_id) => ({ framework_id: fwRow.id, offer_id }));
        const remove = [...have].filter((x) => !want.has(x));
        if (add.length) must(await sb.from("framework_offers").insert(add));
        if (remove.length) must(await sb.from("framework_offers").delete().eq("framework_id", fwRow.id).in("offer_id", remove));
      }
      toast(r.status === "duplicate" ? "No changes to save" : `${isFw ? "Framework" : "Offer"} saved`);
      closeDrawer();
      loadLibrary();
    } catch (err) {
      btn.disabled = false;
      msg.textContent = friendly(err.message);
    }
  });
  openDrawer(form);
}

boot();
