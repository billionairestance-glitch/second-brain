-- Phase 1.7: fixes from get_advisors (security + performance)

-- 0008 rls_enabled_no_policy: make service-role-only access explicit.
create policy app_settings_service_role_all on private.app_settings
  for all to service_role using (true) with check (true);

-- 0001 unindexed_foreign_keys
create index app_settings_owner_user_id_idx on private.app_settings (owner_user_id);
