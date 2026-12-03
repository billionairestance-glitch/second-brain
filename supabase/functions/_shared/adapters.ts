// Source adapters turn a vendor's webhook payload into the generic IngestPayload.
// `ingest` picks one via ?adapter=<name> (default: "generic" = payload is already IngestPayload).
//
// To connect a new source:
//   1. Add an adapter below that maps the vendor payload -> IngestPayload (no I/O needed).
//   2. Point the vendor's webhook at  POST /functions/v1/ingest?adapter=<name>
//      with header  x-ingest-secret: <INGEST_SHARED_SECRET>
//      (if the vendor can't send custom headers, put a relay such as Zapier/Make/n8n in between).
//   3. For pull-based sources (no webhooks), add a fetch step to nightly-update or a small
//      scheduled function that calls `ingest` for each new item.
// Nothing here is source-specific in the database: origin is just a string.
import { fathomToIngest } from "./fathom.ts";

export const SOURCE_TYPES = ["call", "meeting_note", "framework", "offer", "doc", "other"] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export interface IngestPayload {
  type: SourceType;
  origin?: string; // fathom, notion, manual, webhook, zapier ...
  external_id?: string | null; // vendor's id -> enables update-in-place instead of duplicates
  title?: string | null;
  content: string;
  url?: string | null;
  client?: string | { name: string; company?: string | null } | null; // client uuid, or name
  occurred_at?: string | null; // ISO timestamp
  /** Optional structured fields for type framework / offer (strings are secret-scanned like the content). */
  library?: {
    name?: string | null;
    description?: string | null;
    use_when?: string | null; // framework
    body?: string | null; // framework
    price_range?: string | null; // offer
    ideal_client?: string | null; // offer
    deliverables?: string[] | null; // offer
  } | null;
  /** Optional structured call data from the source (e.g. Fathom). Stored right away; auto-tag refines it later. */
  call_meta?: {
    summary?: string | null;
    attendees?: { name: string; role: string | null; email?: string | null }[];
    action_items?: { text: string; owner: string | null; due: string | null; done?: boolean; playback_url?: string | null }[];
  } | null;
}

export class AdapterNotConfigured extends Error {}

type Adapter = (raw: unknown) => IngestPayload;

const generic: Adapter = (raw) => raw as IngestPayload;

// Fathom "new meeting content ready" webhook -> call note. Signature is verified in ingest
// (FATHOM_WEBHOOK_SECRET). Mapping lives in fathom.ts.
const fathom: Adapter = (raw) => fathomToIngest(raw);

// PLACEHOLDER: Notion pages.
// Notion has no native per-page webhook body with content; typically an automation
// (Notion automations, Zapier, Make) sends page id/title/text. Map that here.
const notion: Adapter = (_raw) => {
  throw new AdapterNotConfigured(
    "Notion adapter not configured yet. Map your Notion automation payload to IngestPayload in " +
      "supabase/functions/_shared/adapters.ts (type: 'meeting_note' | 'doc' | 'framework', origin: 'notion', " +
      "external_id: <page id>, content: <page text>, url: <page url>).",
  );
};

export const ADAPTERS: Record<string, Adapter> = { generic, fathom, notion };
