# Second Brain: Standard Operating Procedure

Your consulting knowledge base on Supabase (project `second-brain`, ref `plrxsnpwngduclxmnblz`).
Everything from client work goes in one place, gets tagged and embedded automatically, and can be
searched by meaning. Every AI answer links back to the note it came from.

> **Golden rule: never paste secrets anywhere** (not in notes, chat, commits or this file).
> Keys live only in **Supabase → Edge Functions → Secrets** and in **Vault**. Examples below use
> placeholders like `$INGEST_SHARED_SECRET`. Set them as environment variables on your machine.

---

## The easy way: the web app

Open the Second Brain site (GitHub Pages URL in README.md) and sign in. Everything below can be done in the app:
**Capture** in the header (step 1), **Calls** (digests, needs attention: steps 2–4), **Tasks & projects**,
**Clients → Pre-call brief** (step 5), the header search, and **Ask**.
The curl examples below are for automation and other tools.

## The routine at a glance

| # | When | What you do | What runs |
|---|------|-------------|-----------|
| 1 | After every call | Send the transcript/notes to `ingest` (or let a webhook do it) | Secret scan → dedup → note → chunks → embeddings → AI tags |
| 2 | Every night 02:00 (Belgrade) | Nothing. It's automatic | `nightly-update`: embeds, tags, re-embeds edits, writes a daily digest |
| 3 | Continuously | Glance at tags; fix what's wrong | Source + date tags by code, topic tags by AI |
| 4 | Monday 08:00 (Belgrade) | Read the weekly digest, fix flagged notes | `weekly-review` + `v_untagged_or_stale` |
| 5 | Before a client call | Pull a brief | `pre-call-brief` (+ `ask` for specific questions) |

**Base URL:** `https://plrxsnpwngduclxmnblz.supabase.co/functions/v1`

Set once per terminal session (values come from your password manager, never from a file in this repo):

```bash
export SB_URL="https://plrxsnpwngduclxmnblz.supabase.co/functions/v1"
export INGEST_SHARED_SECRET="<from your password manager>"
```

```powershell
$env:SB_URL = "https://plrxsnpwngduclxmnblz.supabase.co/functions/v1"
$env:INGEST_SHARED_SECRET = Read-Host "Ingest secret"   # typed, not stored
```

---

## 1. Capture after every call → `ingest`

> In the web app: **Calls & notes → Record a note** (calls and meetings only; frameworks/offers are added in **Library**).
> Plan upcoming calls under **Calls & notes → Upcoming**; the recording links itself when it arrives. Your action items
> from calls appear in **Projects & tasks**; the Timeline shows projects as a Gantt chart, click one to see its tasks.

Send anything worth remembering: call transcripts, meeting notes, frameworks, offers, docs.

```bash
curl -X POST "$SB_URL/ingest" \
  -H "Content-Type: application/json" \
  -H "x-ingest-secret: $INGEST_SHARED_SECRET" \
  -d '{
    "type": "call",
    "origin": "manual",
    "external_id": "acme-2026-12-02",
    "title": "Acme: pricing call",
    "content": "Full transcript or notes here...",
    "url": "https://link-to-recording-or-doc",
    "client": "Acme",
    "occurred_at": "2026-12-02T10:00:00+01:00"
  }'
```

```powershell
$body = @{
  type = "call"; origin = "manual"; external_id = "acme-2026-12-02"
  title = "Acme: pricing call"; content = (Get-Content .\transcript.txt -Raw)
  client = "Acme"; occurred_at = "2026-12-02T10:00:00+01:00"
} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$env:SB_URL/ingest" -ContentType "application/json" `
  -Headers @{ "x-ingest-secret" = $env:INGEST_SHARED_SECRET } -Body $body
```

**Fields**

| Field | Required | Notes |
|---|---|---|
| `type` | yes | `call`, `meeting_note`, `framework`, `offer`, `doc`, `other` |
| `content` | yes | Raw text (max ~1.5M chars) |
| `title` | no | Defaults to the first line |
| `origin` | no | Where it came from: `fathom`, `notion`, `manual`, `zapier`… (default `webhook`) |
| `external_id` | no | The source system's id. **Send it whenever you have one**: re-sending the same id with changed content *updates* the note instead of duplicating it |
| `client` | no | Client UUID, name or company. Unknown names are auto-created as `lead` (logged as `client_created`; review them) |
| `url` | no | Link back to the original (recording, Notion page, doc) |
| `occurred_at` | no | ISO time; sets the note date (Belgrade calendar day) |

**What happens**
1. **Secret scanner** redacts API keys, tokens, passwords, private keys, credentials in URLs and
   high-entropy strings to `[REDACTED_SECRET]` *before anything is stored*. Each hit is logged in
   `ingest_log` (`event = secret_redacted`) with the pattern name and count only, never the value.
2. Dedup by `(origin, external_id)`, then by content hash → response `status: "duplicate"`.
3. Source → note → calls/frameworks/offers row → source + date tags → chunks (~400 tokens, keyword-searchable
   at once) → gte-small embeddings filled in the background by `embed-worker` in small batches (long transcripts
   take a minute or two; a 5-minute cron picks up anything left over).
4. Auto-tag (Gemini) runs in the background. Add `?defer_tagging=true` to leave it for the nightly run.

**Responses:** `201 created`, `200 updated`, `200 duplicate`, `400` bad input, `401` wrong/missing secret.

### Fathom (automatic capture, live)
Every recorded Fathom meeting arrives on its own once its content is ready:
1. Fathom → Settings → **API Access** → Manage → **Add Webhook**
   - Destination URL: `https://plrxsnpwngduclxmnblz.supabase.co/functions/v1/ingest?adapter=fathom`
   - Triggers: your meetings (and shared ones if you want them)
   - Include: **transcript, summary, action items** (and CRM matches if you use a CRM)
2. The webhook secret (`whsec_…`) lives in Supabase → Edge Functions → Secrets as `FATHOM_WEBHOOK_SECRET`.
3. Test: record a 2-minute meeting; a few minutes after it ends it appears in `v_recent_notes`.

What arrives: one `call` note (origin `fathom`, external_id = Fathom recording id) with attendees,
Fathom's summary and action items (with playback links) and the full timestamped transcript, all
secret-scanned. Fathom's summary and action items are stored immediately; auto-tag refines them later.
The client is linked when Fathom's CRM match names a company (new names become a `lead`); otherwise
auto-tag matches it to an existing client using the external email domains in the note.
Forged or stale (>5 min) requests are rejected with `401` and logged as `webhook_signature_invalid`.
Re-sent webhooks update the same note instead of duplicating it.

### Other sources
Webhooks call `POST $SB_URL/ingest?adapter=<name>` with the `x-ingest-secret` header.
Adapters live in `supabase/functions/_shared/adapters.ts`:
- `generic` (default): payload is already in the format above. Use this from Zapier/Make/n8n.
- `notion`: placeholder, only needed if you keep notes in Notion.
- If a tool can't send custom headers, put Zapier/Make/n8n in between.

> **Always capture through `ingest`.** Writing notes directly into tables (SQL editor, MCP, other
> apps using the table API) skips the secret scanner. Edits to an existing note's text are fine;
> they're re-embedded and re-tagged automatically.

---

## 2. Nightly AI update (automatic)

`pg_cron` job **`second-brain-nightly-update`** calls `nightly-update` at **02:00 Europe/Belgrade**
(it fires at 00:00 and 01:00 UTC and a guard picks the one that is 02:00 local, so DST is handled).

Each run, idempotent and safe to repeat:
- re-chunks and re-embeds notes that are new or whose title/body changed since their last embedding
- embeds any stray chunks without an embedding
- auto-tags notes that are untagged or edited since their last tagging
- upserts a **daily digest** for yesterday into `digests` (`kind = 'daily'`)

If there's a backlog it continues in follow-up passes (up to 6). Run it by hand any time:

```sql
select private.run_nightly_update(true);      -- SQL editor
```
```bash
curl -X POST "$SB_URL/nightly-update" -H "x-ingest-secret: $INGEST_SHARED_SECRET" -H "Content-Type: application/json" -d '{}'
```

Check results:
```sql
select period_start, summary from digests where kind = 'daily' order by period_start desc limit 7;
select created_at, level, event, details from ingest_log order by created_at desc limit 50;
```

---

## 3. Tags: source, topic, date (automatic, reviewable)

| Kind | Set by | Examples |
|---|---|---|
| `source` | code, at ingest | `call`, `framework`, `fathom`, `manual` |
| `date` | code, at ingest | `2026`, `2026-12` |
| `topic` | Gemini (auto-tag) | `pricing`, `onboarding`, `lead-generation` |
| `custom` | you | anything you like |

`note_tags.added_by` records who added each tag (`system`, `ai`, `manual`). Re-tagging only replaces
**AI** topic tags. Your manual tags are never touched.

```sql
-- See a note's tags
select t.kind, t.name, nt.added_by from note_tags nt join tags t on t.id = nt.tag_id where nt.note_id = '<note-id>';

-- Add a custom tag
insert into tags (name, kind) values ('priority', 'custom') on conflict do nothing;
insert into note_tags (note_id, tag_id, added_by)
select '<note-id>', id, 'manual' from tags where name = 'priority' and kind = 'custom';

-- Fix the client on a note (auto-tag never overrides a client you set)
update notes set client_id = '<client-id>' where id = '<note-id>';

-- Force a re-tag of one note
update notes set tagged_at = null where id = '<note-id>';   -- picked up tonight, or:
```
```bash
curl -X POST "$SB_URL/auto-tag" -H "x-ingest-secret: $INGEST_SHARED_SECRET" -H "Content-Type: application/json" -d '{"note_id":"<note-id>"}'
```

---

## 4. Weekly review

`pg_cron` job **`second-brain-weekly-review`** runs the weekly review **Mondays 08:00 Europe/Belgrade**
(through `nightly-update` with `{"task":"weekly_review"}`, because `weekly-review` itself only accepts your
signed-in session) and saves a `weekly` digest: new notes, clients touched, **your** open + overdue action
items, items owned by others (listed separately), notes needing attention, secrets redacted, errors, plus a
short AI summary with up to 5 priorities.

**Your 15 minutes on Monday:**
1. Read the digest:
   ```sql
   select period_start, period_end, summary, content->'ai'->'priorities' as priorities
   from digests where kind = 'weekly' order by period_start desc limit 1;
   ```
2. Work the fix-list:
   ```sql
   select note_id, title, note_date, reasons from v_untagged_or_stale;
   ```
   - `not_embedded`, `embedding_stale`, `chunks_missing_embedding`, `not_auto_tagged`, `tags_stale`, `no_summary`:
     run the nightly job by hand (section 2). If they persist, check `ingest_log` for errors.
   - `call_without_client`: set `notes.client_id` (section 3).
   - `no_topic_tags`: add a custom tag, or re-run auto-tag.
   - `very_short`: enrich the note, or delete it if it's noise.
3. Close finished action items:
   ```sql
   select action_item_id, text, owner, due_date, overdue, client_name, note_title
   from v_open_action_items where is_mine;          -- "where not is_mine" = owned by others
   select set_action_item_done('<call_id>', '<action_item_id>', true);
   ```
4. Review auto-created clients (`select * from clients where notes like 'Auto-created%'`).

Run it any time: `select private.run_weekly_review(true);`, or the **Run weekly review** button on the Dashboard.

**Mine vs others.** An open item is *mine* when its owner matches a row in `public.owner_aliases`
(default: `me`, `Billionaire Stance`, `Consultant (me)`; matching ignores case), or an attendee of that call
marked `internal` (Fathom does this for your own team), or it has no owner. Everything else is *others*.
Add an alias in the Table Editor (`owner_aliases`, column `alias`) if your name appears differently.

---

## 5. Before a client call → `pre-call-brief`

Use **Clients → Pre-call brief** in the web app. From a script you need your **session token**: these
functions have `verify_jwt` on, so the ingest secret does not work for them.

```bash
curl -X POST "$SB_URL/pre-call-brief" \
  -H "Content-Type: application/json" -H "apikey: $PUBLISHABLE_KEY" -H "Authorization: Bearer $USER_JWT" \
  -d '{"client": "Acme", "top_k": 5}'
```

Returns: client profile, last 5 calls (with summaries + links), open action items (overdue flagged),
past decisions, other notes, frameworks already used with them, and the **frameworks/offers most
relevant to them by meaning**, plus a ~200-word brief citing `[N1]` (notes) / `[L1]` (library items),
with each ref mapped to a `note_id` + `url`. Use `"include_brief": false` for data only.

Then ask specific questions:

```bash
curl -X POST "$SB_URL/ask" \
  -H "Content-Type: application/json" -H "apikey: $PUBLISHABLE_KEY" -H "Authorization: Bearer $USER_JWT" \
  -d '{"question": "What did we agree with Acme about pricing?", "client_id": "<client-id>"}'
```

`ask` answers **only** from your notes and returns `citations: [{ref, note_id, title, source_type, url, date}]`.
If the notes don't support an answer (or the model cites nothing valid) you get exactly
**"Not found in the Second Brain."** Optional filters: `client_id`, `tags`, `date_from`, `date_to`, `match_count`.
If the AI is unavailable (free quota used up, bad key) you get `503` with a `reason` and the matching notes in
`sources`, so you can still open them.

---

## Saved views (open quickly in the Table Editor or via API)

| View | Use it for |
|---|---|
| `v_recent_notes` | Last 30 days, with tags and client |
| `v_client_timeline` | Everything per client, newest first (`where client_name = 'Acme'`) |
| `v_open_action_items` | Open follow-ups, overdue first; `owner_scope` / `is_mine` split yours from others' |
| `v_frameworks_library` | Frameworks, linked offers, usage count, clients used with |
| `v_untagged_or_stale` | The weekly fix-list |

---

## AI employees (Grok bots)

**Connect the first bot** (the Agents page walks you through this and ticks each step)
1. **Agents → Connect Grok bots → Create a key.** It is shown once. Keep the panel open.
2. In the Grok desktop app: the grid icon **Connect apps** (bottom left) → **Add a custom connector**. Copy each field from the panel, then **Add plugin**. The header value starts with `Bearer ` and is about 54 characters. One connector serves all bots.
3. Create a bot in Grok with the agent's name and paste its **first message**. It lights up on the map within seconds. A bot that is not planned appears in the department it names, or in **New arrivals**, where you place it.
4. Paste the **routine** message into a Grok routine, so the bot works on a schedule.

**Every day:** open **N waiting for you** and approve or reject. The bot hears the answer at its next check-in. Nothing a bot logs is published by BrainOS.

**Permissions** are on each agent's record and only you can change them. New arrivals may read the library and write notes, nothing else.

**A key leaked or a bot misbehaves:** Connect Grok bots → **Revoke** next to the key. It stops working at once for every bot that uses it. Create a new key and replace the header value in Grok. To stop one agent, pause or remove it on its record; bots sharing a key can give another name, so revoke the key if you don't trust the bot.

---

## Claude, agents and apps

- **Claude via the Supabase MCP** can read everything (tables, views) and run the RPCs below.
  Ask it things like *"show my open action items for Acme"* or *"what's in v_untagged_or_stale"*.
  To **add** content, have Claude call `ingest` (so the secret scanner runs), not insert rows directly.
- **Other agents/apps via API**
  - *As you (recommended):* sign in with Supabase Auth and send `Authorization: Bearer <user JWT>`
    plus `apikey: <publishable key>`. RLS limits them to your rows. Works for the REST API
    (`/rest/v1/v_open_action_items`, `/rest/v1/rpc/hybrid_search`, …) and for `search`, `ask`,
    `pre-call-brief`, `weekly-review` (these four accept **only** your session) and `ingest`.
  - *Server-to-server:* send `x-ingest-secret` to `ingest`, `auto-tag`, `nightly-update`, `embed-worker`.
    Treat that secret like a password.
- **Useful RPCs:** `hybrid_search(query_text, query_embedding?, …)` (pass `null` embedding for keyword-only;
  plain questions match *any* word and rank by how many match, while `"exact phrases"`, `-exclusions` and `or` keep web-search syntax),
  `match_chunks(query_embedding, …)`, `client_brief_data(client_id)`, `weekly_review_data(start, end)`,
  `notes_needing_work('embed'|'tag')`, `set_action_item_done(call_id, item_id, done)`.

---

## Troubleshooting

| Symptom | Check |
|---|---|
| `401 UNAUTHORIZED_NO_AUTH_HEADER` / `Invalid JWT` | `search` / `ask` / `pre-call-brief` / `weekly-review` need your signed-in session: sign in again in the web app |
| `401` from `ingest` / `auto-tag` / `nightly-update` / `embed-worker` | Wrong/missing `x-ingest-secret`, or the secret is shorter than 16 chars |
| Grok says the connector failed | The header value must be `Bearer ` plus the key itself, not a name. If unsure, create a new key and paste it again |
| `503 GEMINI_API_KEY is not set` | Get a free key at aistudio.google.com, add it under Edge Functions → Secrets |
| `503` "Gemini free quota reached" (`rate_limited`) | Wait for the quota to reset (daily limits reset at midnight Pacific), then run `select private.run_nightly_update(true);` to tag the rest |
| Inserts fail with "owner_id could not be resolved" | `private.app_settings.owner_user_id` isn't set to your user id |
| Notes not tagged / embedded | `select * from ingest_log where level <> 'info' order by created_at desc;` |
| Cron didn't fire | `select * from cron.job_run_details order by start_time desc limit 10;` and `select * from net._http_response order by created desc limit 10;` |

## Where things live

- Migrations: `supabase/migrations/` · Edge Functions: `supabase/functions/` (shared code in `_shared/`)
- Secret **names**: `supabase/functions/.env.example` (never commit values; `.env*` is git-ignored)
- Vault (generated, never displayed): `internal_cron_secret`, `project_url`
