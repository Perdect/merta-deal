-- ============================================================================
-- LOCAL-ONLY shim that emulates the parts of a Supabase project the migrations depend on
-- (schemas, roles, auth.uid()/role()/jwt()). NEVER apply this to a real Supabase project.
-- The auth tables come from the real GoTrue migrations when supabase/local/bin/auth exists;
-- otherwise a minimal auth.users/identities is created below so SQL tests still run.
-- ============================================================================
create schema if not exists extensions;
create schema if not exists auth;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then create role supabase_auth_admin nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'postgres') then create role postgres nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'dashboard_user') then create role dashboard_user nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator noinherit login; end if;
end $$;
grant anon, authenticated, service_role to authenticator;

grant usage on schema public, extensions, auth to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(coalesce(
    current_setting('request.jwt.claim.sub', true),
    (current_setting('request.jwt.claims', true)::jsonb ->> 'sub')
  ), '')::uuid
$$;
create or replace function auth.role() returns text language sql stable as $$
  select coalesce(
    current_setting('request.jwt.claim.role', true),
    (current_setting('request.jwt.claims', true)::jsonb ->> 'role')
  )
$$;
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(current_setting('request.jwt.claims', true), '{}')::jsonb
$$;
grant execute on function auth.uid(), auth.role(), auth.jwt() to anon, authenticated, service_role;

-- 0063 needs pgcrypto's hmac() and Supabase Vault. Where the real ones are installed these do nothing;
-- otherwise (PGlite harnesses, plain Postgres) they are LOCAL stand-ins: the hmac below is NOT an HMAC
-- and the "vault" stores the secret in plain text. Never on a real project.
do $$
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'extensions' and p.proname = 'hmac') then
    execute $f$create function extensions.hmac(data text, key text, type text) returns bytea language sql immutable as 'select sha256(convert_to(key || ''|'' || data, ''UTF8''))'$f$;
  end if;
  if not exists (select 1 from pg_namespace where nspname = 'vault') then
    create schema vault;
    create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, description text, secret text not null, created_at timestamptz not null default now());
    create view vault.decrypted_secrets as select id, name, description, secret, secret as decrypted_secret, created_at from vault.secrets;
    execute $f$create function vault.create_secret(new_secret text, new_name text default null, new_description text default '') returns uuid language sql as 'insert into vault.secrets (secret, name, description) values (new_secret, new_name, new_description) returning id'$f$;
    revoke all on schema vault from public;
  end if;
end $$;
