-- Data fix (2026-12-03): the two seed Northwind calls (2026-11-18, 2026-11-27) were ingested without Fathom
-- metadata, so attendees / action_items / decisions were left to Claude auto-tag, which never succeeded
-- (no Anthropic credits). Re-extracted from sources.raw_content using auto-tag's rules and output shape:
--   attendees {name, role}; action_items {id = first 12 hex of sha256(lower(text)), text, owner, due, done};
--   due only when a date is stated ("by Friday" on Wed 2026-11-18 = 2026-11-20); decisions {text, context}.
-- Nothing is invented: the discovery call has no decisions, so that array stays empty. Credentials shared on
-- the call are redacted and not turned into items. Only fills arrays that are still empty (re-runnable).
with extracted(external_id, attendees, items, decisions) as (
  values
  ('seed-call-northwind-discovery',
   '[{"name":"Consultant (me)","role":"consultant"},
     {"name":"Ana Petrovic","role":"founder, Northwind Advisory"},
     {"name":"Marko Ilic","role":"operations lead, Northwind Advisory"}]'::jsonb,
   '[{"text":"Send Northwind a proposal based on the Growth Sprint","owner":"Consultant (me)","due":"2026-11-25"},
     {"text":"Send a summary of the current pipeline numbers","owner":"Marko Ilic","due":"2026-11-20"}]'::jsonb,
   '[]'::jsonb),
  ('seed-call-northwind-pricing',
   '[{"name":"Consultant (me)","role":"consultant"},
     {"name":"Ana Petrovic","role":"founder, Northwind Advisory"}]'::jsonb,
   '[{"text":"Send the Growth Sprint contract to Northwind","owner":"Consultant (me)","due":"2026-12-01"},
     {"text":"Share a CRM export to baseline the pipeline","owner":"Ana Petrovic","due":"2026-12-04"}]'::jsonb,
   '[{"text":"Growth Sprint at 4,800 EUR per month for three months, starting January 11, 2027","context":"Down from the proposed 5,500 EUR per month, for a January start and a full three-month commitment"},
     {"text":"Weekly coaching call every Thursday at 10:00","context":null},
     {"text":"Northwind will not take new one-off projects below 3,000 EUR; everything goes through the Offer Ladder","context":null}]'::jsonb)
),
with_ids as (
  select e.external_id, e.attendees, e.decisions,
         (select jsonb_agg(jsonb_build_object(
                   'id', substr(encode(extensions.digest(lower(i->>'text'), 'sha256'), 'hex'), 1, 12),
                   'text', i->>'text', 'owner', i->>'owner', 'due', i->>'due', 'done', false) order by ord)
            from jsonb_array_elements(e.items) with ordinality as t(i, ord)) as action_items
    from extracted e
)
update public.calls c
   set attendees    = case when jsonb_array_length(coalesce(c.attendees, '[]')) = 0 then w.attendees else c.attendees end,
       action_items = case when jsonb_array_length(coalesce(c.action_items, '[]')) = 0 then w.action_items else c.action_items end,
       decisions    = case when jsonb_array_length(coalesce(c.decisions, '[]')) = 0 then w.decisions else c.decisions end
  from public.sources s, with_ids w
 where s.id = c.source_id
   and s.external_id = w.external_id;
