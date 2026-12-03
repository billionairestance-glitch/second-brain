-- Data fix (2026-12-03): the 4 seed notes never got a summary (ingest only took Fathom's summary and otherwise
-- waited for Claude auto-tag, which failed: no Anthropic credits). Summaries written from each note's body.
-- Only fills NULLs; auto-tag may replace them with Claude's version later. Summaries are not embedded,
-- so no re-embedding is needed.
update public.notes n
   set summary = v.summary
  from public.sources s,
       (values
         ('seed-offer-growth-sprint',
          'Growth Sprint is a 90-day engagement (4,000–6,000 EUR per month for three months) that installs a predictable lead-generation system for founder-led B2B service firms with 5–30 staff. It covers ideal-client positioning, an outbound and referral playbook, CRM pipeline setup, weekly coaching and a month-three review.'),
         ('seed-framework-offer-ladder',
          'Offer Ladder is a three-rung packaging and pricing framework for service businesses: a fixed-price two-week Diagnostic, a 90-day Core Engagement, and a value-priced Retainer. Use it when clients rely on one-off projects or uneven lead flow; present all three rungs, anchor on the Core Engagement and move clients up one rung at a time.'),
         ('seed-call-northwind-discovery',
          'Discovery call with Ana Petrovic (founder) and Marko Ilic (operations) of Northwind Advisory: lead flow is referral-only and uneven, and they want to grow from about three to six new clients a month, so the Offer Ladder and Growth Sprint were proposed. Next steps: I send a Growth Sprint proposal by November 25 and Marko sends current pipeline numbers by Friday.'),
         ('seed-call-northwind-pricing',
          'Ana Petrovic agreed to the Growth Sprint at 4,800 EUR per month for three months starting January 11, 2027, with weekly coaching calls on Thursdays at 10:00 and no new one-off projects below 3,000 EUR. Next steps: I send the contract by December 1 and Ana shares a CRM export by December 4.')
       ) as v(external_id, summary)
 where s.id = n.source_id
   and s.external_id = v.external_id
   and n.summary is null;
