-- Function auth hardening (2026-12-03)
-- 1. Edge Functions compare x-internal-secret in constant time: they fetch only the SHA-256 digest of the
--    Vault secret (never the value) and compare digests in JS. (The old equality RPC is dropped in 20261203000200, after redeploy.)
-- 2. weekly-review now requires a user JWT (verify_jwt = true), so the Monday cron runs the review through
--    nightly-update ({"task":"weekly_review"}), which authenticates with the internal secret.

create or replace function public.internal_secret_digest()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select encode(extensions.digest(ds.decrypted_secret, 'sha256'), 'hex')
    from vault.decrypted_secrets ds
   where ds.name = 'internal_cron_secret';
$$;
revoke all on function public.internal_secret_digest() from public, anon, authenticated;
grant execute on function public.internal_secret_digest() to service_role;

create or replace function private.run_weekly_review(force boolean default false)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not force and extract(hour from (now() at time zone 'Europe/Belgrade')) <> 8 then
    return null;
  end if;
  return private.invoke_edge_function('nightly-update',
    jsonb_build_object('task', 'weekly_review', 'trigger', case when force then 'manual' else 'cron' end));
end;
$$;
