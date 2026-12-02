// Tag helpers. Source + date tags are deterministic (code); topic tags come from auto-tag (AI).
import type { Db } from "./core.ts";

export type TagKind = "topic" | "source" | "date" | "custom";
export type AddedBy = "system" | "ai" | "manual";

export function normaliseTopic(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

/** Upsert tags by (name, kind) and return name -> id. */
export async function ensureTags(db: Db, names: string[], kind: TagKind): Promise<Map<string, string>> {
  const unique = [...new Set(names.filter(Boolean))];
  const map = new Map<string, string>();
  if (!unique.length) return map;
  const up = await db
    .from("tags")
    .upsert(unique.map((name) => ({ name, kind })), { onConflict: "owner_id,name,kind", ignoreDuplicates: true });
  if (up.error) throw up.error;
  const { data, error } = await db.from("tags").select("id, name").eq("kind", kind).in("name", unique);
  if (error) throw error;
  for (const t of data ?? []) map.set(t.name, t.id);
  return map;
}

export async function linkTags(db: Db, noteId: string, tagIds: string[], addedBy: AddedBy): Promise<void> {
  if (!tagIds.length) return;
  const { error } = await db
    .from("note_tags")
    .upsert(tagIds.map((tag_id) => ({ note_id: noteId, tag_id, added_by: addedBy })), {
      onConflict: "note_id,tag_id",
      ignoreDuplicates: true,
    });
  if (error) throw error;
}

/** source tags: the content type (call, framework, ...) and origin (fathom, manual, ...);
 *  date tags: YYYY and YYYY-MM of the note date. */
export async function applySystemTags(
  db: Db,
  noteId: string,
  sourceType: string,
  origin: string,
  noteDate: string,
): Promise<void> {
  const source = await ensureTags(db, [sourceType, normaliseTopic(origin)], "source");
  const date = await ensureTags(db, [noteDate.slice(0, 4), noteDate.slice(0, 7)], "date");
  await linkTags(db, noteId, [...source.values(), ...date.values()], "system");
}

/** Replace this note's AI topic tags (manual/system tags are never touched). */
export async function replaceAiTopicTags(db: Db, noteId: string, topics: string[]): Promise<string[]> {
  const names = [...new Set(topics.map(normaliseTopic).filter((t) => t.length >= 2))].slice(0, 8);
  const { data: existing, error } = await db
    .from("note_tags")
    .select("tag_id, tags!inner(kind)")
    .eq("note_id", noteId)
    .eq("added_by", "ai")
    .eq("tags.kind", "topic");
  if (error) throw error;
  const oldIds = (existing ?? []).map((r) => r.tag_id);
  if (oldIds.length) {
    const del = await db.from("note_tags").delete().eq("note_id", noteId).in("tag_id", oldIds);
    if (del.error) throw del.error;
  }
  const map = await ensureTags(db, names, "topic");
  await linkTags(db, noteId, [...map.values()], "ai");
  return names;
}
