-- Applied after the Edge Functions were redeployed with the constant-time digest check (20261203000100).
drop function if exists public.verify_internal_secret(text);
