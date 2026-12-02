# Second Brain (Supabase)

Knowledge base for a consulting business: call transcripts, meeting notes, frameworks and offers in
one place, tagged by source/topic/date, searchable by meaning, with AI answers that always cite the
source note. Day-to-day usage is in **[SOP.md](SOP.md)**.

- Supabase project: `second-brain` · ref `plrxsnpwngduclxmnblz` · us-east-1
- API: `https://plrxsnpwngduclxmnblz.supabase.co` · Functions: `…/functions/v1/<name>`
- Embeddings: `gte-small` (384 dims, built into Edge Functions) · LLM: `claude-opus-5-5` (override with `CLAUDE_MODEL`)

## Status (2026-12-02)

| Area | Verified live |
|---|---|
| Schema, RLS (owner-only + service role, anon denied), indexes | ✅ |
| Secret scanner in `ingest` + DB-level backstop trigger | ✅ fake key + password redacted everywhere, log holds counts only |
| Dedup (external_id / content hash) | ✅ |
| Chunking + gte-small embeddings, hybrid / keyword / vector search | ✅ correct note ranked #1 |
| `pre-call-brief` (data + semantic framework/offer match) | ✅ |
| `weekly-review`, daily/weekly digests, cron jobs | ✅ |
| **Claude steps: `auto-tag`, `ask` answer + citation, AI brief/summary** | ⚠️ **not yet verified**: Anthropic account had no API credits. Code paths and error handling are verified; re-run after adding credits (see "Finish verification") |

Test data (all fake) is in the database: client *Northwind Advisory*, *Offer Ladder* framework,
*Growth Sprint* offer, two Northwind call transcripts.

## Web app (`web/`)

A static, no-build web interface published to GitHub Pages by `.github/workflows/pages.yml`
on every push to `main` that touches `web/`. Sign in with your Supabase account (email + password).

| Tab | What it does |
|---|---|
| Dashboard | Counts, open action items (✓ Done), recent notes, needs-attention fix-list, digests, "Run weekly review" |
| Search | Meaning + keyword search via the `search` function (works without Claude credits) |
| Ask | Cited answers via `ask` (needs Anthropic API credits) |
| Clients | Client list, timeline, pre-call brief (with optional AI summary) |
| Library | Frameworks (linked offers, usage) and offers |
| Capture | Paste a transcript/note → `ingest` (secret-scanned, deduped, chunked, embedded) |

Run locally: `python -m http.server 5173 --directory web` then open http://localhost:5173.
`web/config.js` holds only the project URL and the **publishable** key (public by design).
Only the configured owner can use the functions with a session (`is_brain_owner`), and public
sign-ups should stay disabled (Dashboard → Authentication → Sign In / Providers).

## Deploying changes

- Database: add a migration under `supabase/migrations/` (applied via the Supabase MCP or `supabase db push`).
- Edge Functions (all at once, from the repo):
  `npx supabase functions deploy --project-ref plrxsnpwngduclxmnblz --use-api` (after `npx supabase login`).
- Web app: push to `main`; GitHub Actions publishes `web/` to Pages.

## Tables (`public`, all with RLS, `owner_id`, timestamps)

| Table | Purpose |
|---|---|
| `clients` | name, company, status (lead/active/past), industry, notes |
| `sources` | raw ingested item: type, origin, external_id, url, client, occurred_at, raw_content (redacted), content_hash |
| `notes` | clean unit: title, summary, body, note_date, client; `fts` (full-text); `embedded_at` / `tagged_at` / `content_updated_at` drive re-processing |
| `chunks` | ~400-token chunks, `embedding vector(384)` (HNSW cosine), `fts` |
| `calls` | per call/meeting: attendees, action_items (`id, text, owner, due, done`), decisions |
| `frameworks`, `offers` | library; each linked to a searchable note (`note_id`) |
| `tags`, `note_tags` | kinds `source` / `date` (code), `topic` (AI), `custom` (you); `added_by` = system/ai/manual |
| `framework_offers`, `client_frameworks` | links (usage counts) |
| `ingest_log` | audit: ingested, duplicate_skipped, secret_redacted(_db), errors, job runs. Never secret values |
| `digests` | daily (nightly job) and weekly (weekly-review) summaries |

**Views** (security invoker): `v_recent_notes`, `v_client_timeline`, `v_open_action_items`,
`v_frameworks_library`, `v_untagged_or_stale`.

**RPCs:** `hybrid_search`, `match_chunks`, `client_brief_data`, `weekly_review_data`,
`notes_needing_work`, `set_action_item_done`, `try_date`, `upsert_daily_digest` (service role),
`verify_internal_secret` (service role).

## Edge Functions

All deployed with `verify_jwt = false` because each does its own auth: `x-ingest-secret` header,
the Vault-backed `x-internal-secret` (cron), or, where noted, a signed-in user JWT (then RLS applies).

| Function | Auth | Purpose |
|---|---|---|
| `ingest` | ingest/internal secret | Webhook: secret scan → dedup → source/note → tags → chunks → embeddings → background auto-tag. `?adapter=generic\|fathom\|notion`, `?defer_tagging=true` |
| `auto-tag` | + user JWT | Claude: summary, topic tags, client match, attendees, action items, decisions |
| `nightly-update` | ingest/internal secret | Re-chunk new/edited notes, start embedding backlog, tag untagged/edited notes, daily digest; self-continues on backlog |
| `embed-worker` | ingest/internal secret | Embeds pending chunks with gte-small in ~0.9 s batches (Edge per-request CPU limit), re-invoking itself until none are left |
| `search` | + owner session | Meaning + keyword search (gte-small + `hybrid_search`), grouped by note with excerpts; no LLM needed |
| `ask` | + user JWT | Hybrid search → Claude → `{answer, found, citations[]}`; no valid citation ⇒ "Not found in the Second Brain." |
| `pre-call-brief` | + user JWT | Client calls, open items, decisions, linked + semantically matched frameworks/offers, optional cited brief |
| `weekly-review` | + user JWT | 7-day review → `digests` (weekly), with Claude summary + priorities |

### Example requests (placeholders only)

```bash
export SB_URL="https://plrxsnpwngduclxmnblz.supabase.co/functions/v1"
export INGEST_SHARED_SECRET="<from your password manager>"

# Capture a call
curl -X POST "$SB_URL/ingest" -H "Content-Type: application/json" -H "x-ingest-secret: $INGEST_SHARED_SECRET" \
  -d '{"type":"call","origin":"manual","external_id":"acme-2026-12-02","title":"Acme: pricing call","content":"<transcript>","client":"Acme","occurred_at":"2026-12-02T10:00:00+01:00","url":"https://<recording-link>"}'

# Ask (with optional filters)
curl -X POST "$SB_URL/ask" -H "Content-Type: application/json" -H "x-ingest-secret: $INGEST_SHARED_SECRET" \
  -d '{"question":"What did we agree with Acme about pricing?","date_from":"2026-11-01"}'

# Pre-call brief
curl -X POST "$SB_URL/pre-call-brief" -H "Content-Type: application/json" -H "x-ingest-secret: $INGEST_SHARED_SECRET" \
  -d '{"client":"Acme","top_k":5}'

# Weekly review / nightly update on demand
curl -X POST "$SB_URL/weekly-review"  -H "Content-Type: application/json" -H "x-ingest-secret: $INGEST_SHARED_SECRET" -d '{}'
curl -X POST "$SB_URL/nightly-update" -H "Content-Type: application/json" -H "x-ingest-secret: $INGEST_SHARED_SECRET" -d '{}'

# Re-tag one note
curl -X POST "$SB_URL/auto-tag" -H "Content-Type: application/json" -H "x-ingest-secret: $INGEST_SHARED_SECRET" -d '{"note_id":"<uuid>"}'

# As a signed-in user via REST (RLS applies)
curl "https://plrxsnpwngduclxmnblz.supabase.co/rest/v1/v_open_action_items?select=*" \
  -H "apikey: <PUBLISHABLE_KEY>" -H "Authorization: Bearer <USER_JWT>"
curl -X POST "https://plrxsnpwngduclxmnblz.supabase.co/rest/v1/rpc/hybrid_search" \
  -H "apikey: <PUBLISHABLE_KEY>" -H "Authorization: Bearer <USER_JWT>" -H "Content-Type: application/json" \
  -d '{"query_text":"pricing retainer","match_count":5}'
```

## Schedules (pg_cron → pg_net → Edge Function, authenticated with the Vault secret)

| Job | Cron (UTC) | Effective time | Calls |
|---|---|---|---|
| `second-brain-nightly-update` | `0 0,1 * * *` | 02:00 Europe/Belgrade (DST-safe guard) | `private.run_nightly_update()` |
| `second-brain-weekly-review` | `0 6,7 * * 1` | Monday 08:00 Europe/Belgrade | `private.run_weekly_review()` |
| `second-brain-embed-backlog` | `*/5 * * * *` | every 5 min, only acts if chunks await embeddings | `public.request_embedding_run()` |

Manual: `select private.run_nightly_update(true);` / `select private.run_weekly_review(true);`

## Secrets: where they live (values never in this repo)

| Name | Where | Who sets it |
|---|---|---|
| `INGEST_SHARED_SECRET` | Edge Functions → Secrets | you (32+ random chars) |
| `ANTHROPIC_API_KEY` | Edge Functions → Secrets | you |
| `FATHOM_WEBHOOK_SECRET` | Edge Functions → Secrets | you (the `whsec_…` value Fathom shows for the webhook) |
| `CLAUDE_MODEL`, `NIGHTLY_TIME_BUDGET_MS` | Edge Functions → Secrets (optional) | you |
| `internal_cron_secret`, `project_url` | Vault | generated by migration (never displayed) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY` | built into Edge runtime | Supabase |

Names are listed in `supabase/functions/.env.example`; `.env*` files are git-ignored.

## Finish verification (after adding Anthropic API credits)

```sql
select private.run_nightly_update(true);        -- auto-tags the 4 seed notes
-- after ~1-2 min:
select title, summary from notes;               -- summaries filled
select * from v_open_action_items;              -- Northwind items; "send contract by Dec 1" should be overdue
```
Then ask: `{"question":"What price and start date did we agree with Northwind for the Growth Sprint?"}`.
Expected: 4,800 EUR/month starting 11 January 2027, citing **only** "Northwind Advisory: proposal and pricing call".

## What to connect next

1. **Fathom: built and live.** `…/ingest?adapter=fathom` verifies Fathom's signature
   (`FATHOM_WEBHOOK_SECRET`, Standard Webhooks HMAC, 5-minute window) and maps "new meeting content
   ready" payloads (transcript, summary, action items, attendees, CRM company). Only step left: add the
   webhook in Fathom (SOP.md → "Fathom") and record a 2-minute test meeting. Optional: backfill past
   meetings through the same path.
2. **Notion (optional)**: only needed if you keep notes or playbooks in Notion. Otherwise ignore it;
   the placeholder adapter just returns 501.
3. **Serbian content**: gte-small and the `english` full-text config are English-tuned. If many notes are in Serbian, consider a multilingual embedding model and a `simple` text-search config.

Decided, not doing: Auth *leaked password protection* stays off (the advisor warning is accepted), and
the fake Northwind seed data stays in place.

## Repo layout

```
SOP.md                       how to use it day to day
supabase/migrations/         15 migrations, applied in order (also applied live via MCP)
supabase/functions/          ingest, auto-tag, nightly-update, ask, pre-call-brief, weekly-review
supabase/functions/_shared/  scanner, chunker, embeddings, tags, auto-tag, Claude client, search, adapters
supabase/functions/_tests/   local unit tests: node supabase/functions/_tests/scanner_chunker.test.ts
                             and node supabase/functions/_tests/fathom.test.ts
supabase/types/              generated TypeScript types
```
