// Database rules of the Agents page. Run: cd supabase/tests, npm install, npm test
import {makeDb,as,OWNER,OTHER} from "./db.mjs";
const db=await makeDb(); let n=0,bad=0;
const ok=(c,m)=>{n++; if(!c){bad++;console.log("FAIL",m);}};
const own=(q,p=[],u=OWNER)=>as(db,"authenticated",u,t=>t.query(q,p)).then(r=>r.rows);
const svc=(q,p=[])=>as(db,"service_role",null,t=>t.query(q,p)).then(r=>r.rows);
const no=async(p,re,m)=>{try{await p;ok(false,m+" (was allowed)");}catch(e){ok(re.test(e.message),m+": "+e.message);}};
const O=`'${OWNER}'`;
const call=async(f,...a)=>{const r=await svc(`select public.${f}(${a.map((_,i)=>"$"+(i+1)).join(",")}) r`,a);return r[0].r;};
// starter
ok((await own("select public.install_starter_team() r"))[0].r===28,"28 staff");
ok((await own("select public.install_starter_team() r"))[0].r===0,"second install adds nothing");
let c=await own("select d.name,count(a.id)::int c from public.agent_departments d left join public.agents a on a.department_id=d.id group by d.id,d.name,d.position order by d.position");
ok(JSON.stringify(c.map(x=>x.name+x.c))===JSON.stringify(["Leadership6","Business development5","Marketing8","Finance4","Comms4","Tech7"]),"departments "+JSON.stringify(c));
ok((await own("select count(*)::int c from public.agents where state<>'planned' or last_seen_at is not null"))[0].c===0,"all planned");
let sl=await own("select slug,name from public.agents where role<>'staff' order by position"); ok(sl.map(x=>x.slug).join()==="coo,head-of-bd,head-of-marketing,head-of-finance,head-of-comms,head-of-tech",JSON.stringify(sl));
let pm=await own("select permission,level from public.agent_permissions p join public.agents a on a.id=p.agent_id where a.slug='clipper' order by p.position"); ok(pm.map(x=>x.permission+":"+x.level).join()==="choose_clips:head,publish:none,read_calls:allow,read_library:none,read_clients:allow,write_notes:allow,change_clients:none",JSON.stringify(pm));
ok((await own("select 1 from public.agents",[],OTHER)).length===0,"other user sees nothing");
await no(as(db,"anon",null,t=>t.query("select 1 from public.agents")),/permission denied/,"anon read");
for(const f of ["bot_authenticate('x')","bot_connect("+O+",'coo','x')","wake_hook_read("+O+","+O+")"]) await no(own("select public."+f),/permission denied/,"owner session can not call "+f);
await no(svc("select public.decide_agent_action($1,'approved')",[OWNER]),/permission denied/,"service decide");
// keys
const h="a".repeat(64); await own("insert into public.agent_keys(key_hash,key_hint) values($1,'wxyz')",[h]);
ok(await call("bot_authenticate","b".repeat(64))===null,"unknown key");
let k=await call("bot_authenticate",h); ok(k.owner_id===OWNER&&!k.limited,"key ok"); for(let i=0;i<120;i++)k=await call("bot_authenticate",h); ok(k.limited===true,"rate limited after 120");
await no(own("update public.agent_keys set key_hash=$1",["c".repeat(64)]),/can not be changed/,"key immutable");
// connect
const conn=(slug,name,x={})=>svc("select public.bot_connect($1,$2,$3,$4,$5,$6,$7,$8) r",[OWNER,slug,name,x.purpose??null,x.dept??null,x.jobs??[],x.key??null,x.chat??null]).then(r=>r[0].r);
let r=await conn("clipper","Clipper",{chat:"c1"}); ok(r.state==="connected"&&r.department==="Marketing"&&r.reports_to==="Head of Marketing"&&r.purpose.startsWith("Finds the strongest"),"planned by slug");
r=await conn("clipper","Clipper",{chat:"c1",purpose:"evil"}); ok(!r.purpose.includes("evil"),"repeat changes nothing");
r=await conn(null,"sales  REP"); ok(r.agent==="sales-rep","planned by name");
await no(conn(null,"COO"),/connect with their "agent"/,"COO by name refused"); await no(conn(null,"head of tech"),/connect with their/,"head by name refused");
r=await conn("coo","COO"); ok(r.role==="coo"&&r.reports_to==="your owner","COO by slug"); await conn("head-of-marketing","Head of Marketing"); await conn("head-of-bd","Head of BD");
r=await conn(null,"Podcast scout",{dept:"marketing",purpose:"Finds podcasts",jobs:["Find"]}); ok(r.department==="Marketing"&&!r.new_arrival,"unknown to named dept"); ok(r.permissions.filter(p=>p.level!=="none").map(p=>p.permission).join()==="read_library,write_notes","minimum permissions "+JSON.stringify(r.permissions));
let r2=await conn(null,"Podcast scout",{dept:"marketing"}); ok(r2.agent===r.agent,"unknown twice = same");
r=await conn(null,"Drifter",{dept:"Leadership"}); ok(r.department===null&&r.new_arrival&&r.role==="staff","leadership asked -> new arrivals");
r=await conn(null,"Drifter two",{dept:"nowhere"}); ok(r.new_arrival,"unknown dept -> new arrivals");
r=await conn("bd","Tenth one",{dept:"Marketing"}); ok(r.department==="Marketing","tenth");
await no(conn(null,"Eleventh",{dept:"Marketing"}),/full/,"full department"); ok((await own("select 1 from public.agents where name='Eleventh'")).length===0,"nothing created");
await own("insert into public.agents(name,department_id) select 'Twin',id from public.agent_departments where key in ('fin','tech')"); await no(conn(null,"Twin"),/Several agents/,"ambiguous");
await own("update public.agents set state='paused' where slug='copywriter'"); await no(conn("copywriter","Copywriter"),/paused/,"paused");
for(let i=0;i<6;i++)await conn(null,"Bot "+i); await no(conn(null,"Bot 99"),/Ten new bots/,"daily limit");
await no(svc("select public.bot_connect($1,'clipper','Clipper',p_key_agent=>(select id from public.agents where slug='sales-rep'))",[OWNER]),/another agent/,"slug mismatch");
await svc("select public.bot_check_in($1,'clipper',p_chat=>'c2')",[OWNER]); ok((await own("select other_chat_at from public.agents where slug='clipper'"))[0].other_chat_at,"other chat hint");
await no(call("bot_check_in",OWNER,"designer"),/connect_agent first/,"planned can not check in"); await no(call("bot_check_in",OWNER,"nope"),/no agent/,"unknown slug");
// removal
await own("update public.agents set retired_at=now() where slug='bot-0'"); await no(conn("bot-0","Bot 0"),/removed/,"removed bot by slug"); await no(conn(null,"Bot 0"),/removed/,"removed bot by name");
await no(own("delete from public.agents where slug='bot-1'"),/log is kept/,"delete refused"); await no(own("update public.agents set retired_at=now() where slug='coo'"),/can not be removed/,"COO kept");
await no(own("update public.agents set department_id=(select id from public.agent_departments where key='bd') where slug='head-of-tech'"),/Leadership/,"head can not move");
await no(own("update public.agents set department_id=(select id from public.agent_departments where key='lead') where slug='designer'"),/Leadership holds/,"staff not in leadership");
// runs / actions
let run=await call("bot_start_run",OWNER,"clipper","r1","routine"); ok((await call("bot_start_run",OWNER,"clipper","r1","routine")).run_id===run.run_id,"run retry");
const log=(who,ext,kind,x={})=>svc("select public.bot_log_action($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r",[OWNER,who,x.run??null,ext,kind,x.title??"T",x.body??null,x.url??null,JSON.stringify(x.links??[]),x.perm??null]).then(r=>r[0].r);
let a=await log("clipper","a1","clip",{run:run.run_id,body:"key sk-ant-abcdefghijklmnopqrstuvwxyz123"}); ok(a.approval==="pending"&&a.review==="waiting","head level");
ok((await log("clipper","a1","clip")).action_id===a.action_id,"action retry"); ok((await own("select body from public.agent_actions where id=$1",[a.action_id]))[0].body.includes("REDACTED"),"redacted");
await no(log("clipper","a2","post"),/no access/,"none refused"); ok((await log("clipper","a3","research")).approval==="not_needed","allow"); await no(log("clipper","a4","report",{run:OWNER}),/no run/,"foreign run");
await own("update public.agent_permissions set level='ask' where permission='publish' and agent_id=(select id from public.agents where slug='clipper')"); let b=await log("clipper","a5","post"); ok(b.approval==="pending"&&b.review==="not_needed","ask level");
// nobody but the owner approves
await no(svc("update public.agent_actions set approval='approved' where id=$1",[a.action_id]),/Only the owner/,"service update approval");
await no(svc("select set_config('brainos.deciding',$1,true), (with u as (update public.agent_actions set approval='approved' where id=$1::uuid returning 1) select count(*) from u)",[a.action_id]),/modifying CTE|WITH clause|data-modifying|Only the owner/i,"service forging the marker");
await no(as(db,"service_role",null,async t=>{await t.query("select set_config('brainos.deciding',$1,true)",[a.action_id]);await t.query("update public.agent_actions set approval='approved' where id=$1",[a.action_id]);}),/Only the owner/,"marker without owner session");
await no(own("update public.agent_actions set approval='approved' where id=$1",[a.action_id]),/Only the owner/,"direct update by owner goes through the function");
await no(svc("insert into public.agent_actions(owner_id,agent_id,external_id,kind,title,approval) select owner_id,id,'z','post','x','approved' from public.agents where slug='clipper'"),/already decided/,"insert approved");
await no(svc("update public.agent_actions set title='swap' where id=$1",[a.action_id]),/can not be edited/,"swap content");
await no(svc("update public.agent_permissions set level='allow' where permission='publish'"),/Only the owner/,"service raises permission");
await no(svc("insert into public.agent_permissions(owner_id,agent_id,permission,label,level) select owner_id,id,'x_y','x','allow' from public.agents where slug='clipper'"),/Only the owner/,"service adds permission");
ok((await own("select public.decide_agent_action($1,'approved') r",[a.action_id],OTHER))[0].r===false,"other user decides nothing");
// reviews
let v=await call("bot_get_reviews",OWNER,"head-of-marketing"); ok(v.reviews.length===1&&v.reviews[0].action_id===a.action_id,"review list"); ok((await call("bot_get_reviews",OWNER,"head-of-bd")).reviews.length===0,"other dept empty");
await no(call("bot_review_action",OWNER,"head-of-bd",a.action_id,"ready"),/nothing to check/,"review other dept"); await no(call("bot_review_action",OWNER,"clipper",a.action_id,"ready"),/Only a head/,"staff review"); await no(call("bot_review_action",OWNER,"coo",a.action_id,"ready"),/Only a head/,"coo review");
await call("bot_review_action",OWNER,"head-of-marketing",a.action_id,"changes","tighter"); ok((await call("bot_check_in",OWNER,"clipper")).changes_requested.length===1,"changes reach the bot"); await call("bot_mark_picked_up",OWNER,"clipper",a.action_id);
r=await call("bot_review_action",OWNER,"head-of-marketing",a.action_id,"ready"); ok((await own("select approval from public.agent_actions where id=$1",[a.action_id]))[0].approval==="pending","review never approves");
ok((await own("select public.decide_agent_action($1,'approved','go') r",[a.action_id]))[0].r,"owner decides"); ok((await own("select public.decide_agent_action($1,'rejected') r",[a.action_id]))[0].r===false,"decided once");
let d=await call("bot_get_decisions",OWNER,"clipper"); ok(d.decisions.length===1&&d.decisions[0].owner_note==="go"&&d.still_waiting===1,"decision"+JSON.stringify(d)); await no(call("bot_mark_picked_up",OWNER,"sales-rep",a.action_id),/no decision/,"other agent pick up"); await call("bot_mark_picked_up",OWNER,"clipper",a.action_id); ok((await call("bot_get_decisions",OWNER,"clipper")).decisions.length===0,"picked up");
ok((await call("bot_finish_run",OWNER,"clipper",run.run_id,"done","ok")).status==="done","finish"); await no(call("bot_finish_run",OWNER,"sales-rep",run.run_id,"done","x"),/no run/,"finish other's run");
// creation
await no(call("bot_create_department",OWNER,"head-of-bd","X","y","z"),/Only the COO/,"head creates dept"); await no(call("bot_create_agent",OWNER,"coo","X","y",[],"z"),/Only a head/,"coo creates agent"); await no(call("bot_create_agent",OWNER,"clipper","X","y",[],"z"),/Only a head/,"staff creates agent");
r=await call("bot_create_department",OWNER,"coo","Legal","Contracts","we need it"); ok(r.head.name==="Head of Legal"&&r.head.state==="planned"&&r.head.permissions.filter(p=>p.level!=="none").length===2,"dept+head minimum "+JSON.stringify(r));
await no(call("bot_create_department",OWNER,"coo","legal","","x"),/already/,"dup dept"); await call("bot_create_department",OWNER,"coo","Ops","","x"); await no(call("bot_create_department",OWNER,"coo","Ninth","","x"),/eight/,"cap 8"); 
r=await call("bot_create_agent",OWNER,"head-of-bd","Caller","Calls",["Call"],"why"); ok(r.department==="Business development"&&r.state==="planned"&&r.permissions.filter(p=>p.level!=="none").map(p=>p.permission).join()==="read_library,write_notes","agent by head");
await call("bot_create_agent",OWNER,"head-of-bd","C2","x",[],"y"); await call("bot_create_agent",OWNER,"head-of-bd","C3","x",[],"y"); await no(call("bot_create_agent",OWNER,"head-of-bd","C4","x",[],"y"),/already created 3/,"3 a day");
await no(own("select public.create_agent('A','b',p_by=>(select id from public.agents where slug='coo'))"),/Not allowed/,"owner as bot"); await no(call("bot_list_team",OWNER,"clipper"),/Only the COO/,"staff list team"); ok((await call("bot_list_team",OWNER,"coo")).departments.length===8,"list team");
// department rules
await no(own("update public.agent_departments set name='Mk' where key='mkt'"),/can not be renamed/,"core rename"); await no(own("delete from public.agent_departments where key='mkt'"),/can not be removed/,"core delete");
await own("update public.agent_departments set name='Law' where name='Legal'"); ok((await own("select 1 from public.agents where name='Head of Law'")).length===1,"head renamed");
await own("update public.agents set department_id=(select id from public.agent_departments where name='Law') where slug='qa-tester'"); let na=await own("select public.create_agent('Lawyer','x',(select id from public.agent_departments where name='Law')) r"); await no(own("delete from public.agent_departments where name='Law'"),/created in Law first/,"dept with own agents");
await own("update public.agents set retired_at=now() where id=$1",[na[0].r]); await own("delete from public.agent_departments where name='Law'"); r=(await own("select d.key,(select retired_at is not null from public.agents where name='Head of Law') r from public.agents a join public.agent_departments d on d.id=a.department_id where a.slug='qa-tester'"))[0]; ok(r.key==="tech"&&r.r,"moved home, head retired "+JSON.stringify(r));
let nd=(await own("select public.create_department('Events','Runs events',p_move=>array(select id from public.agents where slug='designer')) r"))[0].r; r=(await own("select a.slug, a.origin,(select color from public.agent_departments where id=$1) c,(select count(*)::int from public.agent_permissions p where p.agent_id=a.id and level<>'none') p,(select department_id=$1 from public.agents where slug='designer') m from public.agents a where heads_department_id=$1",[nd]))[0]; ok(r.origin==="me"&&r.p===7&&r.m,"owner dept "+JSON.stringify(r));
// notes & links
const N=(t,o="manual")=>own("with s as (insert into public.sources(type,origin,content_hash) values($1,$2,gen_random_uuid()::text) returning id) insert into public.notes(source_id,title,body) select id,'t','body' from s returning id",[t,o]).then(r=>r[0].id);
let nc=await N("call"),nf=await N("framework"),nx=await N("doc","agent"); const rd=async s=>(await svc("select x from public.agents a, lateral public.bot_readable_notes(a.id,$1) x where a.slug=$2",[[nc,nf,nx],s])).map(x=>x.x);
ok((await rd("clipper")).length===2,"calls only"); r=await rd("podcast-scout"); ok(r.length===1&&r[0]===nf,"library only"); await no(call("bot_get_note",OWNER,"podcast-scout",nc),/may read/,"note refused");
r=await call("bot_note_begin",OWNER,"podcast-scout","h1","Title","text"); ok(r.save&&r.approval==="not_needed","note begin"); await call("bot_note_saved",OWNER,r.action_id,nx); ok((await rd("podcast-scout")).includes(nx),"own note readable");
await no(log("podcast-scout","l1","research",{links:[{type:"note",id:OWNER}]}),/no note/,"bad link"); await own("delete from public.notes where id=$1",[nx]); ok((await own("select 1 from public.agent_links where entity_id=$1",[nx])).length===0,"links cleaned");
let cl=(await own("insert into public.clients(name,company) values('Acme','Acme Inc') returning id"))[0].id; ok((await call("bot_scope",OWNER,"clipper","acme")).client_id===cl,"client by name"); await no(call("bot_get_client",OWNER,"podcast-scout",cl),/no access/,"client refused"); ok((await call("bot_get_client",OWNER,"clipper",cl)).name==="Acme","client read");
// vault
await svc("select public.wake_hook_save($1,(select id from public.agents where slug='clipper'),'https://x/y','kk','x')",[OWNER]); await svc("select public.wake_hook_save($1,(select id from public.agents where slug='clipper'),'https://x/z','k2','x')",[OWNER]);
ok((await db.query("select count(*)::int c from vault.secrets where name like 'agent_wake%'")).rows[0].c===1,"one secret"); r=await svc("select public.wake_hook_read($1,(select id from public.agents where slug='clipper')) r",[OWNER]); ok(r[0].r.key==="k2","read"); await own("delete from public.agent_wake_hooks"); ok((await db.query("select count(*)::int c from vault.secrets where name like 'agent_wake%'")).rows[0].c===0,"secret gone");
// account deletion still works; other tables' redaction unchanged
await own("update public.notes set body='key sk-ant-abcdefghijklmnopqrstuvwxyz123' where id=$1",[nc]); ok((await own("select body from public.notes where id=$1",[nc]))[0].body.includes("REDACTED"),"notes redaction");
let pub=(await db.query("select tablename from pg_publication_tables order by 1")).rows.map(x=>x.tablename).join(); ok(pub==="agent_actions,agent_departments,agent_keys,agent_runs,agents,ingest_log,tasks",pub);
try{await db.query("delete from auth.users where id=$1",[OWNER]); ok((await db.query("select count(*)::int c from public.agents")).rows[0].c===0,"account deletion cascades");}catch(e){ok(false,"account deletion: "+e.message+" "+(e.where??""));}
console.log(n+" checks, "+bad+" failed"); process.exit(bad?1:0);
