-- The bits of Supabase that the migration leans on, for a plain Postgres.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon; create role authenticated; create role supabase_auth_admin;
  end if;
end $$;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, last_sign_in_at timestamptz);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as
  $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
grant usage on schema auth to anon, authenticated;
-- Supabase hands out new functions to everybody by default
alter default privileges in schema public grant execute on functions to anon, authenticated;
