// Throwaway in-memory Postgres with every migration applied. Never connects to the real project.
import {fileURLToPath} from "node:url";
import fs from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {vector} from "@electric-sql/pglite-pgvector";
import {pgcrypto} from "@electric-sql/pglite/contrib/pgcrypto";
export const OWNER="11111111-1111-4111-8111-111111111111", OTHER="22222222-2222-4222-8222-222222222222";
const dir=fileURLToPath(new URL("../migrations/",import.meta.url));
export async function makeDb(){
 const db=new PGlite({extensions:{vector,pgcrypto}});
 await db.exec(`
 create role anon; create role authenticated; create role service_role bypassrls;
 create schema auth; create schema extensions; create schema vault; create schema cron; create schema net;
 grant usage on schema auth,extensions,public to anon,authenticated,service_role;
 create extension pgcrypto with schema extensions;
 create table auth.users(id uuid primary key, email text, created_at timestamptz default now(), raw_app_meta_data jsonb, raw_user_meta_data jsonb);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create function auth.role() returns text language sql stable as $$select current_user::text$$;
 create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
 grant execute on all functions in schema auth to public;
 create table vault.secrets(id uuid primary key default gen_random_uuid(), name text unique, description text, secret text);
 create view vault.decrypted_secrets as select *, secret as decrypted_secret from vault.secrets;
 create function vault.create_secret(s text, n text default null, d text default '', k uuid default null) returns uuid language sql as $$insert into vault.secrets(secret,name,description) values(s,n,d) returning id$$;
 create function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;
 create function cron.unschedule(text) returns boolean language sql as $$select true$$;
 create table cron.job(jobid bigint, jobname text, schedule text, command text);
 create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 1000) returns bigint language sql as $$select 1::bigint$$;
 create publication supabase_realtime;
 alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
 alter default privileges in schema public grant all on functions to anon,authenticated,service_role;
 insert into auth.users(id,email) values('${OWNER}','a@example.com');
 `);
 for(const f of fs.readdirSync(dir).filter(f=>f.endsWith(".sql")).sort()){
  let q=fs.readFileSync(dir+f,"utf8").replace(/create extension if not exists pg_(cron|net)[^;]*;/g,"");
  try{ await db.exec(q);}catch(e){ console.log("MIGRATION FAIL",f,e.message,e.position??"",e.where??""); if(f>="20261225")process.exit(1);}
  if(f.includes("000100_helpers")) await db.exec(`update private.app_settings set owner_user_id='${OWNER}'`);
 }
 // The single-user rule blocks a second account; the tests need one to prove isolation.
 await db.exec(`set session_replication_role=replica; insert into auth.users(id,email) values('${OTHER}','b@example.com'); set session_replication_role=origin;`);
 return db;
}
export const as=async(db,role,uid,fn)=>db.transaction(async tx=>{await tx.query(`select set_config('request.jwt.claim.sub',$1,true)`,[uid??""]);await tx.exec(`set local role ${role}`);return fn(tx);});
