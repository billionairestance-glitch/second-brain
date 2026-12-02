-- Phase 0: extensions for semantic search + scheduling + HTTP from SQL
create extension if not exists vector with schema extensions;
create extension if not exists pg_cron;            -- installs into its own "cron" schema
create extension if not exists pg_net with schema extensions;
