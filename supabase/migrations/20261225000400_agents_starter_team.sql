-- Agents page (2026-12-25), part 4 of 4: the starter team.
-- Installed by a button on the page, never by a migration. Safe to run twice: it only adds what is missing and
-- never changes or brings back something the owner edited or removed. Everyone starts as planned, with no activity.
create or replace function public.install_starter_team()
returns int
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
  v_owner uuid := auth.uid();
  v_dept uuid;
  v_agent uuid;
  v_added int := 0;
  d jsonb;
  s jsonb;
  c_departments constant jsonb := $json$[
    {"key":"bd","name":"Business development","short":"BD","about":"Finds clients and turns them into deals","color":"#ffb86b","purpose":"Sets targets, decides which leads to chase, and hires new agents into the sales team.","jobs":["Prioritise the pipeline","Create BD agents"],"tools":["CRM","BrainOS"],"position":1},
    {"key":"mkt","name":"Marketing","short":null,"about":"Content for you and your clients","color":"#ff5fa2","purpose":"Plans the content calendar, briefs the crew, and hires new agents into marketing.","jobs":["Plan the calendar","Create marketing agents"],"tools":["X","LinkedIn","BrainOS"],"position":2},
    {"key":"fin","name":"Finance","short":null,"about":"Money in, money out, and what it means","color":"#5fd39a","purpose":"Watches cash and margins, checks the books, and hires new agents into finance.","jobs":["Watch cash and margin","Create finance agents"],"tools":["Accounting","BrainOS"],"position":3},
    {"key":"com","name":"Comms","short":null,"about":"Everything people hear from you","color":"#d9a8ff","purpose":"Keeps every message on voice, decides what needs you, and hires new agents into comms.","jobs":["Guard the voice","Create comms agents"],"tools":["Email","BrainOS"],"position":4},
    {"key":"tech","name":"Tech","short":null,"about":"Builds and runs your sites, apps and automations","color":"#5fd3ff","purpose":"Decides what gets built and in which order, reviews releases, and hires new agents into tech.","jobs":["Set the build order","Create tech agents"],"tools":["GitHub","BrainOS"],"position":5}
  ]$json$;
  c_staff constant jsonb := $json$[
    {"dept":"bd","name":"Competitor analyst","purpose":"Tracks what competitors offer, charge and post, and flags changes you should answer.","jobs":["Track competitors","Compare offers and prices"],"tools":["X","LinkedIn","Website","BrainOS"],"reads":"l","extra":[["send_messages","Send messages to people","none"]]},
    {"dept":"bd","name":"Lead researcher","purpose":"Finds companies that fit your ideal client and gathers what a rep needs to know.","jobs":["Find matching leads","Fill in lead profiles"],"tools":["LinkedIn","CRM","BrainOS"],"reads":"lk","extra":[["add_leads","Add leads to the CRM","allow"]]},
    {"dept":"bd","name":"Outreach agent","purpose":"Writes the first message and the follow-ups for each lead.","jobs":["Write first messages","Follow up"],"tools":["LinkedIn","Email","CRM"],"reads":"lk","extra":[["send_messages","Send messages to people","head"]]},
    {"dept":"bd","name":"Sales rep","purpose":"Works live deals: preps calls, answers questions, and moves each deal forward.","jobs":["Move deals forward","Prepare sales calls"],"tools":["CRM","Email","Calendar","BrainOS"],"reads":"clk","extra":[["send_messages","Send messages to people","head"],["move_deals","Move deals in the CRM","allow"]]},
    {"dept":"bd","name":"Offer handler","purpose":"Matches each lead to the right offer, answers price and scope questions, and writes the proposal.","jobs":["Match leads to offers","Write proposals"],"tools":["CRM","Email","BrainOS"],"reads":"clk","extra":[["change_prices","Quote or change a price","head"],["send_proposals","Send a proposal","head"]]},
    {"dept":"mkt","name":"Social media manager","purpose":"Schedules posts, watches replies, and keeps each account active on X and LinkedIn.","jobs":["Schedule posts","Watch replies"],"tools":["X","LinkedIn","BrainOS"],"reads":"lk","extra":[["publish","Publish to X and LinkedIn","head"]]},
    {"dept":"mkt","name":"Researcher","purpose":"Watches each niche and flags trends worth reacting to within minutes.","jobs":["Watch for trends","Flag them in minutes"],"tools":["X","LinkedIn","BrainOS"],"reads":"lk","extra":[["publish","Publish to X and LinkedIn","none"]]},
    {"dept":"mkt","name":"Copywriter","purpose":"Writes posts, threads and scripts in the right voice, from calls, clips and trends.","jobs":["Write posts","Write scripts"],"tools":["Client podcasts","BrainOS"],"reads":"clk","extra":[["draft_posts","Draft posts","allow"],["publish","Publish to X and LinkedIn","head"]]},
    {"dept":"mkt","name":"Clipper","purpose":"Finds the strongest moments in client podcasts. The head of Marketing checks clips and timestamps, then brings them to you.","jobs":["Cut podcast clips","Pick timestamps"],"tools":["Client podcasts","BrainOS"],"reads":"ck","extra":[["choose_clips","Choose clips and timestamps","head"],["publish","Publish to X and LinkedIn","none"]]},
    {"dept":"mkt","name":"Video editor","purpose":"Turns raw clips into finished videos: pacing, captions, hooks and formats.","jobs":["Edit videos","Add captions"],"tools":["Client podcasts","BrainOS"],"reads":"lk","extra":[["publish","Publish to X and LinkedIn","none"]]},
    {"dept":"mkt","name":"Designer","purpose":"Makes visuals, covers and carousels that match each brand.","jobs":["Make visuals","Make covers"],"tools":["Website","BrainOS"],"reads":"lk","extra":[["publish","Publish to X and LinkedIn","none"]]},
    {"dept":"mkt","name":"Newsletter editor","purpose":"Collects the week's best material and turns it into one newsletter.","jobs":["Write the newsletter","Grow the list"],"tools":["Email","Website","BrainOS"],"reads":"cl","extra":[["send_newsletter","Send the newsletter","head"]]},
    {"dept":"mkt","name":"Analytics","purpose":"Measures how every post performs and tells the crew what to repeat.","jobs":["Track post results","Report what worked"],"tools":["X","LinkedIn","BrainOS"],"reads":"lk","extra":[["publish","Publish to X and LinkedIn","none"]]},
    {"dept":"fin","name":"Bookkeeper","purpose":"Records income and costs, matches receipts, and flags spending that looks like waste.","jobs":["Keep the books","Track spending"],"tools":["Accounting","Email","BrainOS"],"reads":"","extra":[["move_money","Move money","none"]]},
    {"dept":"fin","name":"Invoicing agent","purpose":"Prepares invoices from signed deals and chases the late ones.","jobs":["Prepare invoices","Chase late payments"],"tools":["Accounting","CRM","Email"],"reads":"k","extra":[["send_invoices","Send an invoice","head"],["move_money","Move money","none"]]},
    {"dept":"fin","name":"Financial analyst","purpose":"Forecasts cash from open deals and fixed costs, and works out what each offer really earns.","jobs":["Forecast cash flow","Check offer margins"],"tools":["Accounting","CRM","BrainOS"],"reads":"lk","extra":[["change_prices","Change a price","none"],["move_money","Move money","none"]]},
    {"dept":"fin","name":"Tax preparer","purpose":"Gathers what your accountant needs and tracks filing deadlines.","jobs":["Prepare tax files","Track deadlines"],"tools":["Accounting","Calendar"],"reads":"","extra":[["file_taxes","File anything","none"],["move_money","Move money","none"]]},
    {"dept":"com","name":"Inbox manager","purpose":"Sorts your email, drafts replies, books calls, and brings forward what needs you.","jobs":["Sort the inbox","Book calls"],"tools":["Email","Calendar","BrainOS"],"reads":"k","extra":[["send_messages","Send messages to people","head"],["book_meetings","Book a meeting","head"]]},
    {"dept":"com","name":"Client updates","purpose":"Summarises client calls and writes each client a regular update on progress and next steps.","jobs":["Write client updates","Summarise calls"],"tools":["Email","CRM","BrainOS"],"reads":"clk","extra":[["send_messages","Send messages to people","head"]]},
    {"dept":"com","name":"PR writer","purpose":"Writes press releases, bios and pitches, and finds places to send them.","jobs":["Write press pieces","Find outlets"],"tools":["Email","X","BrainOS"],"reads":"l","extra":[["send_messages","Send messages to people","head"]]},
    {"dept":"com","name":"Community manager","purpose":"Answers comments and messages and spots people worth talking to.","jobs":["Answer comments","Spot warm leads"],"tools":["X","LinkedIn","CRM"],"reads":"l","extra":[["reply_public","Reply in public","head"]]},
    {"dept":"tech","name":"Website builder","purpose":"Builds and updates landing pages and client sites.","jobs":["Build websites","Update pages"],"tools":["Website","GitHub","BrainOS"],"reads":"l","extra":[["release_changes","Release changes to live","head"]]},
    {"dept":"tech","name":"App developer","purpose":"Builds features and fixes bugs in your apps.","jobs":["Build app features","Fix bugs"],"tools":["GitHub","BrainOS"],"reads":"l","extra":[["release_changes","Release changes to live","head"]]},
    {"dept":"tech","name":"Automation engineer","purpose":"Connects your tools and builds the automations behind the business.","jobs":["Build automations","Connect tools"],"tools":["CRM","GitHub","BrainOS"],"reads":"l","extra":[["release_changes","Release changes to live","head"]]},
    {"dept":"tech","name":"AI engineer","purpose":"Tunes the other agents: their instructions, tools and results, so each one keeps improving.","jobs":["Tune the agents","Test new models"],"tools":["GitHub","BrainOS"],"reads":"l","extra":[["change_instructions","Change an agent's instructions","head"]]},
    {"dept":"tech","name":"Data engineer","purpose":"Looks after the databases: structure, imports, backups and clean records.","jobs":["Look after databases","Clean up records"],"tools":["CRM","GitHub","BrainOS"],"reads":"l","extra":[["change_database","Change a live database","head"]]},
    {"dept":"tech","name":"QA tester","purpose":"Tests every release before it goes out and reports what broke.","jobs":["Test releases","Report bugs"],"tools":["Website","GitHub","BrainOS"],"reads":"","extra":[["release_changes","Release changes to live","none"]]},
    {"dept":"tech","name":"Security monitor","purpose":"Checks access, exposed keys and strange activity, and raises the alarm.","jobs":["Watch for threats","Review access"],"tools":["GitHub","Email"],"reads":"","extra":[["remove_access","Remove access","head"]]}
  ]$json$;
begin
  if v_owner is null then
    raise exception 'Sign in first' using errcode = 'BO001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('agents:' || v_owner, 0));

  for d in select value from jsonb_array_elements(c_departments) loop
    if not exists (select 1 from public.agent_departments x where x.owner_id = v_owner and x.key = d ->> 'key') then
      if exists (select 1 from public.agent_departments x where x.owner_id = v_owner and lower(x.name) = lower(d ->> 'name')) then
        raise exception 'You already have a department called %. Rename it, then install the starter team.', d ->> 'name' using errcode = 'BO001';
      end if;
      insert into public.agent_departments (owner_id, key, is_core, name, short_name, about, color, position)
      values (v_owner, d ->> 'key', true, d ->> 'name', d ->> 'short', d ->> 'about', d ->> 'color', (d ->> 'position')::float8)
      returning id into v_dept;
      update public.agents a
         set purpose = d ->> 'purpose',
             jobs = array(select jsonb_array_elements_text(d -> 'jobs')),
             tools = array(select jsonb_array_elements_text(d -> 'tools'))
       where a.heads_department_id = v_dept;
    end if;
  end loop;

  for s in select value from jsonb_array_elements(c_staff) loop
    v_agent := null;
    -- by slug, so one that was renamed or removed is not added again
    if exists (select 1 from public.agents a where a.owner_id = v_owner
                  and a.slug = btrim(regexp_replace(lower(s ->> 'name'), '[^a-z0-9]+', '-', 'g'), '-')) then
      continue;
    end if;
    select x.id into v_dept from public.agent_departments x where x.owner_id = v_owner and x.key = s ->> 'dept';
    insert into public.agents (owner_id, name, department_id, home_department_id, origin, purpose, jobs, tools)
    values (v_owner, s ->> 'name', v_dept, v_dept, 'starter', s ->> 'purpose',
            array(select jsonb_array_elements_text(s -> 'jobs')), array(select jsonb_array_elements_text(s -> 'tools')))
    returning id into v_agent;
    update public.agent_permissions p
       set level = case when position(case p.permission when 'read_calls' then 'c' when 'read_library' then 'l' else 'k' end in s ->> 'reads') > 0
                        then 'allow' else 'none' end
     where p.agent_id = v_agent and p.permission in ('read_calls', 'read_library', 'read_clients');
    insert into public.agent_permissions (owner_id, agent_id, permission, label, level, position)
    select v_owner, v_agent, e.value ->> 0, e.value ->> 1, e.value ->> 2, 10 + e.ordinality
      from jsonb_array_elements(s -> 'extra') with ordinality e;
    v_added := v_added + 1;
  end loop;
  return v_added;
end;
$fn$;
revoke all on function public.install_starter_team() from public, anon, service_role;
grant execute on function public.install_starter_team() to authenticated;
