-- 0084: a delivery partner can ask for their MD Rider account and data to be deleted (26 Dec 2026).
--
-- Google Play asks for this from inside the app and from a public web page that needs no app and no
-- sign-in. Deactivating is not enough: the sign-in and the personal data are really removed.
--
-- WHY THE ACCOUNT IS ERASED IN PLACE AND THE auth.users ROW IS NOT DELETED
--   auth.users -> profiles (on delete cascade) -> delivery_partners (cascade) -> delivery_assignments (cascade),
--   delivery_locations (cascade), reviews.rider_id (cascade). So deleting the sign-in row would silently
--   delete every delivery the rider ever made, or be refused by the tables that say "on delete restrict":
--   rider_earnings, rider_payouts, rider_cash_remittances, delivery_proofs (rider_id), and every
--   "references profiles(id)" with no rule (orders.user_id, order_status_history.actor_id, payments.collected_by,
--   support_messages.sender_id, rider_payouts.created_by ...). Either way a delivery, cash, earning or payout
--   record would be lost or the delete would fail. So:
--     * the sign-in is ERASED: email replaced by a placeholder that cannot receive mail, phone and password
--       removed, identities / sessions / refresh tokens deleted, banned. Nobody can sign in with it again.
--     * the profile and the partner row stay as an anonymous shell ("Deleted rider AB12CD34") so that the
--       delivery, cash, earning, payout and proof rows that point at them keep working.
--
-- WHAT IS DELETED: sign-in (as above), name, mobile, email, photo, vehicle number, licence number, Aadhaar
--   last four, emergency contact, last known position, the GPS trail (delivery_locations), push
--   subscriptions, the rider's notifications (and staff alerts that carry the rider's id), saved addresses
--   on that account, the delivery partner application(s) of the same person, their place in the preferred
--   riders list, and the personal keys inside audit rows about the partner.
-- WHAT IS KEPT: delivery assignments and their timestamps, cash collection and hand-over records, earnings
--   and payouts, delivery OTP events, delivery proof photos (the customer's delivery record), customer
--   ratings (they no longer name the rider), audit rows (who did what and when).
--
-- IDENTITY: nothing is deleted on the word of a web form. A request made inside the app is proven by the
--   session. A request from the public page waits until staff confirm it by calling the mobile number
--   ALREADY on the rider's record, or in person (admin_verify_rider_deletion, audited).
--
-- The rider's separate shopping account (mobile + OTP, another auth.users row) is never touched here.
--
-- Pure ASCII. Safe to run twice. Not applied by this file's author: the owner approves production changes.

-- ---------------------------------------------------------------------------
-- 1. Settings
-- ---------------------------------------------------------------------------
insert into public.settings (key, value, "group", label, description, is_public) values
  ('rider_account_deletion_days', '0', 'riders', 'Rider account deletion: days to complete',
   'Shown on the public deletion page and in the rider app as "within N days of confirming it is you". 0 = no time is stated.', true),
  ('rider_deletion_hourly_limit', '20', 'riders', 'Rider deletion requests per hour (all visitors)',
   'The public deletion form refuses new requests above this number in one hour.', false),
  ('rider_deletion_contact_daily_limit', '3', 'riders', 'Rider deletion requests per contact per day',
   'The public deletion form refuses more than this many requests for one mobile number or email in 24 hours.', false)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Columns and the request table
-- ---------------------------------------------------------------------------
alter table public.delivery_partners add column if not exists deleted_at timestamptz;
comment on column public.delivery_partners.deleted_at is 'Set by admin_execute_rider_deletion (0084): the account was deleted at the rider''s request. The row stays as an anonymous shell for the delivery and money records.';

create table if not exists public.rider_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('web', 'app')),
  name text check (name is null or length(name) <= 80),
  contact text check (contact is null or length(contact) <= 120),
  contact_kind text check (contact_kind is null or contact_kind in ('mobile', 'email')),
  reason text check (reason is null or length(reason) <= 500),
  partner_id uuid references public.delivery_partners(id) on delete set null,
  matched_by text check (matched_by is null or matched_by in ('auto', 'staff', 'session')),
  status text not null default 'pending' check (status in ('pending', 'verified', 'processing', 'completed', 'rejected', 'cancelled')),
  verified_at timestamptz,
  verified_by uuid references public.profiles(id) on delete set null,
  verified_via text check (verified_via is null or verified_via in ('app_session', 'call_registered_number', 'in_person')),
  verification_note text check (verification_note is null or length(verification_note) <= 500),
  started_at timestamptz,
  started_by uuid references public.profiles(id) on delete set null,
  processed_at timestamptz,
  processed_by uuid references public.profiles(id) on delete set null,
  rejected_at timestamptz,
  rejected_by uuid references public.profiles(id) on delete set null,
  reject_reason text check (reject_reason is null or length(reject_reason) <= 500),
  cancelled_at timestamptz,
  summary jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists rider_deletion_requests_status_idx on public.rider_deletion_requests (status, created_at desc);
create index if not exists rider_deletion_requests_contact_idx on public.rider_deletion_requests (contact, created_at desc) where contact is not null;
-- One open request per delivery partner, whatever is retried.
create unique index if not exists rider_deletion_requests_one_open_per_partner on public.rider_deletion_requests (partner_id)
  where partner_id is not null and status in ('pending', 'verified', 'processing');
comment on table public.rider_deletion_requests is 'Account deletion requests of delivery partners (0084). Admins only; riders and the public read nothing here directly.';

alter table public.rider_deletion_requests enable row level security;
drop policy if exists rider_deletion_requests_admin_read on public.rider_deletion_requests;
create policy rider_deletion_requests_admin_read on public.rider_deletion_requests for select using (public.is_admin());
revoke all on public.rider_deletion_requests from anon;
revoke insert, update, delete, truncate on public.rider_deletion_requests from authenticated;

-- ---------------------------------------------------------------------------
-- 3. Internal helpers (never callable by clients)
-- ---------------------------------------------------------------------------
create or replace function public._rider_deletion_mask(p_contact text, p_kind text)
returns text language sql immutable as $$
  select case
    when p_contact is null or p_contact = '' then null
    when p_kind = 'email' then left(p_contact, 1) || '***' || coalesce(substring(p_contact from '@.*$'), '')
    else '******' || right(p_contact, 4) end
$$;
revoke all on function public._rider_deletion_mask(text, text) from public, anon, authenticated;

/** "Deleted rider AB12CD34": the name the anonymous shell carries. */
create or replace function public._rider_deletion_label(p_partner_id uuid)
returns text language sql immutable as $$ select 'Deleted rider ' || upper(left(replace(p_partner_id::text, '-', ''), 8)) $$;
revoke all on function public._rider_deletion_label(uuid) from public, anon, authenticated;

/**
 * What stands in the way of deleting this partner, and what a deletion would remove and keep (counts only).
 * blockers: active_delivery, cash_due, upi_unconfirmed, unpaid_earnings, payout_processing.
 */
create or replace function public._rider_deletion_plan(p_partner_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare dp public.delivery_partners; v_blockers jsonb := '[]'::jsonb; v_active int; v_orders text; v_cash numeric; v_upi int; v_unpaid numeric; v_unpaid_n int; v_processing int;
  v_phone text; v_email text;
begin
  select * into dp from public.delivery_partners where id = p_partner_id;
  if dp.id is null then return jsonb_build_object('blockers', '[]'::jsonb, 'keep', '{}'::jsonb, 'remove', '{}'::jsonb); end if;

  select count(*), string_agg(o.order_number, ', ' order by a.created_at) into v_active, v_orders
  from public.delivery_assignments a join public.orders o on o.id = a.order_id
  where a.rider_id = dp.id and a.status in ('accepted', 'picked_up');
  if v_active > 0 then
    v_blockers := v_blockers || jsonb_build_object('code', 'active_delivery', 'count', v_active,
      'message', format('Holds %s active %s (%s). It must be delivered, handed back or unassigned first.', v_active, case when v_active = 1 then 'delivery' else 'deliveries' end, v_orders));
  end if;

  v_cash := coalesce((public._rider_cash(dp.id) ->> 'due')::numeric, 0);
  select count(*) into v_upi from public.cod_collections k where k.rider_id = dp.id and k.collected_mode = 'upi' and k.upi_verified_at is null;
  if v_upi > 0 then
    v_blockers := v_blockers || jsonb_build_object('code', 'upi_unconfirmed', 'count', v_upi,
      'message', format('%s UPI payment%s collected by this rider %s not confirmed yet (Admin, Payments).', v_upi, case when v_upi = 1 then '' else 's' end, case when v_upi = 1 then 'is' else 'are' end));
  end if;
  if v_cash > 0 then
    v_blockers := v_blockers || jsonb_build_object('code', 'cash_due', 'amount', v_cash,
      'message', format('%s%s of collected money is still to be handed over (record the hand-over first).', U&'\20B9', to_char(v_cash, 'FM999999990.00')));
  end if;

  select coalesce(sum(amount), 0), count(*) into v_unpaid, v_unpaid_n from public.rider_earnings where rider_id = dp.id and status in ('pending', 'failed');
  select count(*) into v_processing from public.rider_payouts where rider_id = dp.id and status = 'processing';
  if v_unpaid <> 0 then
    v_blockers := v_blockers || jsonb_build_object('code', 'unpaid_earnings', 'amount', v_unpaid, 'count', v_unpaid_n,
      'message', format('%s%s of earnings (%s %s) is not paid out yet (create and settle the payout first).', U&'\20B9', to_char(v_unpaid, 'FM999999990.00'), v_unpaid_n, case when v_unpaid_n = 1 then 'entry' else 'entries' end));
  end if;
  if v_processing > 0 then
    v_blockers := v_blockers || jsonb_build_object('code', 'payout_processing', 'count', v_processing,
      'message', format('%s payout%s still open (mark it paid or failed first).', v_processing, case when v_processing = 1 then ' is' else 's are' end));
  end if;

  select public._mobile10(p.phone), lower(nullif(btrim(p.email), '')) into v_phone, v_email from public.profiles p where p.id = dp.user_id;
  return jsonb_build_object(
    'blockers', v_blockers,
    'keep', jsonb_build_object(
      'assignments', (select count(*) from public.delivery_assignments where rider_id = dp.id),
      'earnings', (select count(*) from public.rider_earnings where rider_id = dp.id),
      'payouts', (select count(*) from public.rider_payouts where rider_id = dp.id),
      'cash_handovers', (select count(*) from public.rider_cash_remittances where rider_id = dp.id),
      'cash_collections', (select count(*) from public.cod_collections where rider_id = dp.id),
      'delivery_photos', (select count(*) from public.delivery_proofs where rider_id = dp.id),
      'ratings', (select count(*) from public.reviews where rider_id = dp.id)),
    'remove', jsonb_build_object(
      'gps_points', (select count(*) from public.delivery_locations where rider_id = dp.id),
      'notifications', (select count(*) from public.notifications where user_id = dp.user_id),
      'push_subscriptions', (select count(*) from public.push_subscriptions where user_id = dp.user_id),
      'addresses', (select count(*) from public.addresses where user_id = dp.user_id),
      'applications', (select count(*) from public.rider_applications ra where ra.created_user_id = dp.user_id or (v_phone is not null and ra.phone = v_phone) or (v_email is not null and lower(ra.email) = v_email))));
end $$;
revoke all on function public._rider_deletion_plan(uuid) from public, anon, authenticated;

/** Files that belong to the account: everything under avatars/<user id>/, and the profile photo's own path. */
create or replace function public._rider_deletion_files(p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_paths text[] := '{}'; v_more text[]; v_url text; v_path text;
begin
  if to_regclass('storage.objects') is not null then
    begin
      execute 'select coalesce(array_agg(s.name order by s.name), ''{}'') from storage.objects s where s.bucket_id = $1 and s.name like $2'
        into v_more using 'avatars', p_user_id::text || '/%';
      v_paths := v_paths || coalesce(v_more, '{}');
    exception when others then null;   -- the caller still gets the profile photo's path below
    end;
  end if;
  select avatar_url into v_url from public.profiles where id = p_user_id;
  v_path := substring(coalesce(v_url, '') from '/storage/v1/object/public/avatars/([^?#]+)');
  if v_path is not null and v_path like p_user_id::text || '/%' and not (v_path = any (v_paths)) then v_paths := v_paths || v_path; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('bucket', 'avatars', 'path', p) order by p) from unnest(v_paths) p), '[]'::jsonb);
end $$;
revoke all on function public._rider_deletion_files(uuid) from public, anon, authenticated;

/**
 * Erases one sign-in in place: sessions, refresh tokens, identities, MFA factors and one-time tokens are
 * deleted; the email becomes p_placeholder; phone, password, tokens and user metadata are removed; the
 * user is banned. Tables and columns are looked up first, because the auth schema differs between
 * Supabase versions (and the local test database has only users + identities).
 */
create or replace function public._rider_deletion_erase_sign_in(p_user_id uuid, p_placeholder text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_sets text[] := array['email = $2']; c record; v_n int; v_sessions int := 0; v_tokens int := 0; v_identities int := 0; v_check text;
begin
  if p_user_id is null or p_placeholder is null then raise exception 'RIDER_DELETE: Nothing to erase.'; end if;
  if to_regclass('auth.users') is null then raise exception 'RIDER_DELETE: The sign-in table is not reachable. Nothing was deleted.'; end if;
  begin
    if to_regclass('auth.sessions') is not null then
      execute 'delete from auth.sessions where user_id = $1' using p_user_id; get diagnostics v_sessions = row_count;
    end if;
    if to_regclass('auth.refresh_tokens') is not null then
      execute 'delete from auth.refresh_tokens where user_id::text = $1' using p_user_id::text; get diagnostics v_tokens = row_count;
    end if;
    if to_regclass('auth.identities') is not null then
      execute 'delete from auth.identities where user_id = $1' using p_user_id; get diagnostics v_identities = row_count;
    end if;
    if to_regclass('auth.mfa_factors') is not null then execute 'delete from auth.mfa_factors where user_id = $1' using p_user_id; end if;
    if to_regclass('auth.one_time_tokens') is not null then execute 'delete from auth.one_time_tokens where user_id = $1' using p_user_id; end if;

    for c in select column_name from information_schema.columns where table_schema = 'auth' and table_name = 'users' loop
      if c.column_name in ('phone', 'phone_confirmed_at', 'invited_at', 'confirmation_sent_at', 'recovery_sent_at', 'email_change_sent_at', 'phone_change_sent_at', 'reauthentication_sent_at', 'last_sign_in_at') then
        v_sets := array_append(v_sets, format('%I = null', c.column_name));
      elsif c.column_name in ('encrypted_password', 'confirmation_token', 'recovery_token', 'email_change', 'email_change_token_new', 'email_change_token_current', 'phone_change', 'phone_change_token', 'reauthentication_token') then
        v_sets := array_append(v_sets, format('%I = ''''', c.column_name));
      elsif c.column_name = 'raw_user_meta_data' then
        v_sets := array_append(v_sets, 'raw_user_meta_data = ''{}''::jsonb');
      elsif c.column_name = 'banned_until' then
        v_sets := array_append(v_sets, 'banned_until = now() + interval ''100 years''');
      elsif c.column_name = 'updated_at' then
        v_sets := array_append(v_sets, 'updated_at = now()');
      end if;
    end loop;
    execute 'update auth.users set ' || array_to_string(v_sets, ', ') || ' where id = $1' using p_user_id, p_placeholder;
    get diagnostics v_n = row_count;
  exception when insufficient_privilege then
    raise exception 'RIDER_DELETE: The database is not allowed to change sign-ins, so nothing was deleted. Ask the developer to check the auth schema permissions.';
  end;
  if v_n <> 1 then raise exception 'RIDER_DELETE: The sign-in for this account was not found, so nothing was deleted.'; end if;
  execute 'select email from auth.users where id = $1' into v_check using p_user_id;
  if v_check is distinct from p_placeholder then raise exception 'RIDER_DELETE: The sign-in could not be erased, so nothing was deleted.'; end if;
  return jsonb_build_object('sessions', v_sessions, 'refresh_tokens', v_tokens, 'identities', v_identities,
    'banned', exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'banned_until'));
end $$;
revoke all on function public._rider_deletion_erase_sign_in(uuid, text) from public, anon, authenticated;

/** Audit rows stay (who, what, when); the personal keys inside the ones about this partner are removed. */
create or replace function public._rider_deletion_scrub_audit(p_partner_id uuid, p_user_id uuid, p_other_ids text[])
returns int language plpgsql security definer set search_path = public as $$
declare v_keys text[] := array['full_name', 'name', 'fullName', 'phone', 'mobile', 'email', 'avatar_url', 'vehicle_number', 'license_number', 'aadhaar_last4',
  'emergency_contact', 'current_lat', 'current_lng', 'last_location_at', 'contact', 'reason', 'note', 'password']; v_n int;
begin
  update public.audit_logs l set before_data = case when jsonb_typeof(l.before_data) = 'object' then l.before_data - v_keys else l.before_data end,
                                 after_data = case when jsonb_typeof(l.after_data) = 'object' then l.after_data - v_keys else l.after_data end
  where ((l.entity = 'delivery_partners' and l.entity_id = p_partner_id::text)
      or (l.entity in ('profiles', 'users') and l.entity_id = p_user_id::text)
      or (l.entity in ('rider_applications', 'rider_deletion_requests') and l.entity_id = any (coalesce(p_other_ids, '{}'))))
    and ((jsonb_typeof(l.before_data) = 'object' and l.before_data ?| v_keys) or (jsonb_typeof(l.after_data) = 'object' and l.after_data ?| v_keys));
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public._rider_deletion_scrub_audit(uuid, uuid, text[]) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. A deleted partner stays deleted
-- ---------------------------------------------------------------------------
-- Counters (rating, totals) may still move when a customer rates an old delivery; the status, the online
-- switch, the position and the personal fields may not, except from the deletion itself.
create or replace function public.delivery_partners_deleted_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.deleted_at is null or coalesce(current_setting('md.rider_deletion', true), '') = 'rpc' then return new; end if;
  if new.deleted_at is distinct from old.deleted_at or new.status is distinct from old.status or new.is_online is distinct from old.is_online
     or new.user_id is distinct from old.user_id or new.vehicle_number is distinct from old.vehicle_number or new.license_number is distinct from old.license_number
     or new.aadhaar_last4 is distinct from old.aadhaar_last4 or new.emergency_contact is distinct from old.emergency_contact
     or new.current_lat is distinct from old.current_lat or new.current_lng is distinct from old.current_lng then
    raise exception 'RIDER_DELETED: This delivery partner account was deleted at the rider''s request and cannot be used again.';
  end if;
  return new;
end $$;
revoke all on function public.delivery_partners_deleted_guard() from public, anon, authenticated;
drop trigger if exists delivery_partners_deleted_guard_trg on public.delivery_partners;
create trigger delivery_partners_deleted_guard_trg before update on public.delivery_partners
  for each row execute function public.delivery_partners_deleted_guard();

-- The profile of a deleted partner keeps its erased values, whoever writes to it.
create or replace function public.profiles_deleted_rider_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('md.rider_deletion', true), '') = 'rpc' then return new; end if;
  if exists (select 1 from public.delivery_partners dp where dp.user_id = new.id and dp.deleted_at is not null) then
    new.full_name := old.full_name; new.phone := old.phone; new.email := old.email; new.avatar_url := old.avatar_url; new.is_active := old.is_active;
  end if;
  return new;
end $$;
revoke all on function public.profiles_deleted_rider_guard() from public, anon, authenticated;
drop trigger if exists profiles_deleted_rider_guard_trg on public.profiles;
create trigger profiles_deleted_rider_guard_trg before update on public.profiles
  for each row
  when (old.full_name is distinct from new.full_name or old.phone is distinct from new.phone or old.email is distinct from new.email
        or old.avatar_url is distinct from new.avatar_url or old.is_active is distinct from new.is_active)
  execute function public.profiles_deleted_rider_guard();

-- ---------------------------------------------------------------------------
-- 5. The public request (no account, no app)
-- ---------------------------------------------------------------------------
/**
 * Leaves a deletion request from the public page. The answer is the same whether or not a delivery partner
 * matches, and whether or not the request was already there: it never says that an account exists.
 * Nothing is verified here; the request starts "pending".
 */
create or replace function public.submit_rider_deletion_request(p_name text, p_contact text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'); v_raw text := btrim(coalesce(p_contact, ''));
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 500), ''); v_kind text; v_contact text; v_digits text;
  v_partner uuid; v_matches int; v_id uuid; v_answer jsonb := jsonb_build_object('ok', true);
begin
  if length(v_name) < 2 or length(v_name) > 80 then raise exception 'RIDER_DELETE: Enter your name as it is on your delivery partner account.'; end if;
  if position('@' in v_raw) > 0 then
    v_contact := lower(v_raw); v_kind := 'email';
    if length(v_contact) > 120 or v_contact !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'RIDER_DELETE: Enter a valid email address, or your 10-digit mobile number.'; end if;
  else
    v_digits := regexp_replace(v_raw, '\D', '', 'g'); v_contact := right(v_digits, 10); v_kind := 'mobile';
    if length(v_digits) not between 10 and 12 or v_contact !~ '^[6-9][0-9]{9}$' then raise exception 'RIDER_DELETE: Enter your registered 10-digit mobile number, or your sign-in email address.'; end if;
  end if;

  -- The same contact with a request still open: nothing new is saved, the answer is the same.
  if exists (select 1 from public.rider_deletion_requests r where r.contact = v_contact and r.status in ('pending', 'verified', 'processing')) then return v_answer; end if;
  if (select count(*) from public.rider_deletion_requests r where r.contact = v_contact and r.created_at > now() - interval '24 hours') >= public.get_setting_num('rider_deletion_contact_daily_limit', 3) then
    raise exception 'RIDER_DELETE: We already have several requests for this contact today. Please write to us by email instead.';
  end if;
  if (select count(*) from public.rider_deletion_requests r where r.source = 'web' and r.created_at > now() - interval '1 hour') >= public.get_setting_num('rider_deletion_hourly_limit', 20) then
    raise exception 'RIDER_DELETE: We cannot take more requests on this page right now. Please write to us by email instead.';
  end if;

  if v_kind = 'mobile' then
    select count(*), (array_agg(dp.id))[1] into v_matches, v_partner
    from public.delivery_partners dp join public.profiles p on p.id = dp.user_id
    where dp.deleted_at is null and public._mobile10(p.phone) = v_contact;
  else
    select count(*), (array_agg(dp.id))[1] into v_matches, v_partner
    from public.delivery_partners dp join public.profiles p on p.id = dp.user_id left join auth.users u on u.id = p.id
    where dp.deleted_at is null and (lower(u.email) = v_contact or lower(p.email) = v_contact);
  end if;
  if v_matches <> 1 then v_partner := null; end if;   -- none, or more than one: staff match it by hand
  -- That partner already has a request open (for example from the app): nothing new is saved.
  if v_partner is not null and exists (select 1 from public.rider_deletion_requests r where r.partner_id = v_partner and r.status in ('pending', 'verified', 'processing')) then return v_answer; end if;

  insert into public.rider_deletion_requests (source, name, contact, contact_kind, reason, partner_id, matched_by, status)
  values ('web', v_name, v_contact, v_kind, v_reason, v_partner, case when v_partner is not null then 'auto' end, 'pending')
  returning id into v_id;
  perform public.audit('rider.deletion_requested', 'rider_deletion_requests', v_id::text, null, jsonb_build_object('source', 'web', 'matched', v_partner is not null));
  perform public.notify_admins('rider_deletion', 'Account deletion request from the website',
    case when v_partner is not null
      then 'A delivery partner asked to delete their account. Confirm it is them by calling the number on their rider record, then verify the request under Riders, Deletion requests.'
      else 'Someone asked to delete a delivery partner account, and no rider matches the contact they typed. Check it under Riders, Deletion requests.' end,
    jsonb_build_object('request_id', v_id, 'url', '/admin/riders#deletion-requests'));
  return v_answer;
end $$;
revoke all on function public.submit_rider_deletion_request(text, text, text) from public;
grant execute on function public.submit_rider_deletion_request(text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. The rider's own functions (the session is the proof of identity)
-- ---------------------------------------------------------------------------
/** What the rider app shows: the latest request (never another rider's), deliveries in hand, the stated days. */
create or replace function public.rider_my_account_deletion()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare dp public.delivery_partners; r public.rider_deletion_requests; v_active int;
begin
  select * into dp from public.delivery_partners where user_id = auth.uid();
  if dp.id is null then raise exception 'NOT_A_RIDER'; end if;
  select * into r from public.rider_deletion_requests where partner_id = dp.id order by created_at desc limit 1;
  select count(*) into v_active from public.delivery_assignments where rider_id = dp.id and status in ('accepted', 'picked_up');
  return jsonb_build_object('supported', true, 'active', v_active, 'days', public.get_setting_num('rider_account_deletion_days', 0),
    'request', case when r.id is null then null else jsonb_build_object('id', r.id, 'status', r.status, 'source', r.source, 'created_at', r.created_at,
      'open', r.status in ('pending', 'verified', 'processing'),
      'reject_reason', case when r.status = 'rejected' then r.reject_reason end) end);
end $$;
revoke all on function public.rider_my_account_deletion() from public, anon;
grant execute on function public.rider_my_account_deletion() to authenticated;

/**
 * "Delete account" in the rider app. Refused while a delivery is in hand (ACTIVE_DELIVERIES). The rider is
 * set offline and their open offers are closed, the request is born verified (the session proves who asks),
 * and admins are told once. A repeat answers the request that is already open.
 */
create or replace function public.rider_request_account_deletion(p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare dp public.delivery_partners; pr public.profiles; r public.rider_deletion_requests; v_active int; v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 500), '');
  v_contact text; v_kind text; v_closed int;
begin
  select * into dp from public.delivery_partners where user_id = auth.uid() for update;
  if dp.id is null then raise exception 'NOT_A_RIDER'; end if;
  if dp.deleted_at is not null then raise exception 'RIDER_DELETED: This delivery partner account was deleted at the rider''s request and cannot be used again.'; end if;

  select * into r from public.rider_deletion_requests where partner_id = dp.id and status in ('pending', 'verified', 'processing') for update;
  if r.id is not null and r.status <> 'pending' then
    return jsonb_build_object('ok', true, 'already', true, 'id', r.id, 'status', r.status);
  end if;

  update public.delivery_assignments set status = 'expired', responded_at = coalesce(responded_at, now()) where rider_id = dp.id and status = 'offered';
  get diagnostics v_closed = row_count;
  select count(*) into v_active from public.delivery_assignments where rider_id = dp.id and status in ('accepted', 'picked_up');
  if v_active > 0 then
    raise exception 'ACTIVE_DELIVERIES: You have active deliveries. Complete all deliveries before asking to delete your account.';
  end if;
  perform set_config('md.rider_availability', 'rpc', true);
  update public.delivery_partners set is_online = false, offline_after_deliveries = false, offline_after_at = null where id = dp.id;
  perform set_config('md.rider_availability', '', true);

  if r.id is not null then
    -- A request left on the website for this rider: the signed-in rider confirms it is theirs.
    update public.rider_deletion_requests set status = 'verified', verified_at = now(), verified_by = null, verified_via = 'app_session',
      verification_note = 'Confirmed by the rider, signed in to the app.', reason = coalesce(v_reason, reason), updated_at = now()
    where id = r.id returning * into r;
    perform public.audit('rider.deletion_verified', 'rider_deletion_requests', r.id::text, null, jsonb_build_object('method', 'app_session', 'partner_id', dp.id));
  else
    select * into pr from public.profiles where id = dp.user_id;
    v_contact := public._mobile10(pr.phone); v_kind := 'mobile';
    if v_contact is null then v_contact := lower(nullif(btrim(pr.email), '')); v_kind := case when v_contact is not null then 'email' end; end if;
    insert into public.rider_deletion_requests (source, name, contact, contact_kind, reason, partner_id, matched_by, status, verified_at, verified_via, verification_note)
    values ('app', left(nullif(btrim(pr.full_name), ''), 80), v_contact, v_kind, v_reason, dp.id, 'session', 'verified', now(), 'app_session', 'Asked by the rider, signed in to the app.')
    returning * into r;
    perform public.audit('rider.deletion_requested', 'rider_deletion_requests', r.id::text, null, jsonb_build_object('source', 'app', 'partner_id', dp.id));
    perform public.audit('rider.deletion_verified', 'rider_deletion_requests', r.id::text, null, jsonb_build_object('method', 'app_session', 'partner_id', dp.id));
  end if;
  perform public.notify_admins('rider_deletion', 'A delivery partner asked to delete their account',
    'The request came from the rider app, so it is already confirmed as theirs. Settle cash and payouts, then delete the account under Riders, Deletion requests.',
    jsonb_build_object('request_id', r.id, 'rider_id', dp.id, 'url', '/admin/riders#deletion-requests'));
  if v_closed > 0 or dp.is_online then
    begin perform public.dispatch_pending(); exception when others then null; end;   -- the closed offers go to the riders who are left
  end if;
  return jsonb_build_object('ok', true, 'already', false, 'id', r.id, 'status', r.status);
end $$;
revoke all on function public.rider_request_account_deletion(text) from public, anon;
grant execute on function public.rider_request_account_deletion(text) to authenticated;

/** "I changed my mind": the rider withdraws their own open request, whatever stage it is at. */
create or replace function public.rider_cancel_account_deletion()
returns jsonb language plpgsql security definer set search_path = public as $$
declare dp public.delivery_partners; r public.rider_deletion_requests;
begin
  select * into dp from public.delivery_partners where user_id = auth.uid();
  if dp.id is null then raise exception 'NOT_A_RIDER'; end if;
  select * into r from public.rider_deletion_requests where partner_id = dp.id and status in ('pending', 'verified', 'processing') for update;
  if r.id is null then return jsonb_build_object('ok', true, 'cancelled', false); end if;
  update public.rider_deletion_requests set status = 'cancelled', cancelled_at = now(), updated_at = now() where id = r.id;
  perform public.audit('rider.deletion_cancelled', 'rider_deletion_requests', r.id::text, jsonb_build_object('status', r.status), jsonb_build_object('by', 'rider', 'partner_id', dp.id));
  perform public.notify_admins('rider_deletion', 'A delivery partner withdrew their deletion request',
    'They cancelled it in the rider app. Nothing was deleted and nothing more is needed.',
    jsonb_build_object('request_id', r.id, 'rider_id', dp.id, 'url', '/admin/riders#deletion-requests'));
  return jsonb_build_object('ok', true, 'cancelled', true, 'id', r.id);
end $$;
revoke all on function public.rider_cancel_account_deletion() from public, anon;
grant execute on function public.rider_cancel_account_deletion() to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Staff
-- ---------------------------------------------------------------------------
/**
 * The requests (p_status null = every status, 'open' = pending + verified + processing), newest first, each
 * with the contact masked, the matched rider, and for an open one what blocks the deletion and what it would
 * remove and keep. `riders` is the list a request can be matched to by hand.
 */
create or replace function public.admin_rider_deletion_requests(p_status text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return jsonb_build_object(
    'days', public.get_setting_num('rider_account_deletion_days', 0),
    'requests', coalesce((
      select jsonb_agg(x.row order by x.created_at desc) from (
        select r.created_at, jsonb_build_object(
          'id', r.id, 'source', r.source, 'status', r.status, 'name', r.name,
          'contact_masked', public._rider_deletion_mask(r.contact, r.contact_kind), 'contact_kind', r.contact_kind, 'reason', r.reason,
          'matched_by', r.matched_by, 'created_at', r.created_at,
          'partner', case when dp.id is null then null else jsonb_build_object('id', dp.id, 'name', p.full_name, 'phone', p.phone, 'status', dp.status, 'deleted', dp.deleted_at is not null) end,
          'typed_matches_registered', case when dp.id is null or r.source <> 'web' or r.contact is null then null
            when r.contact_kind = 'mobile' then public._mobile10(p.phone) is not distinct from r.contact
            else lower(coalesce(p.email, '')) = r.contact or exists (select 1 from auth.users u where u.id = p.id and lower(u.email) = r.contact) end,
          'verified_at', r.verified_at, 'verified_via', r.verified_via, 'verification_note', r.verification_note, 'verified_by_name', vb.full_name,
          'started_at', r.started_at, 'processed_at', r.processed_at, 'processed_by_name', pb.full_name,
          'rejected_at', r.rejected_at, 'reject_reason', r.reject_reason, 'cancelled_at', r.cancelled_at,
          'plan', case when dp.id is not null and dp.deleted_at is null and r.status in ('pending', 'verified', 'processing') then public._rider_deletion_plan(dp.id) end,
          'summary', r.summary) as row
        from public.rider_deletion_requests r
        left join public.delivery_partners dp on dp.id = r.partner_id
        left join public.profiles p on p.id = dp.user_id
        left join public.profiles vb on vb.id = r.verified_by
        left join public.profiles pb on pb.id = r.processed_by
        where p_status is null or r.status = p_status or (p_status = 'open' and r.status in ('pending', 'verified', 'processing'))
        order by r.created_at desc limit 200) x), '[]'::jsonb),
    'counts', (select coalesce(jsonb_object_agg(s.status, s.n), '{}'::jsonb) from (select status, count(*) n from public.rider_deletion_requests group by status) s),
    'riders', coalesce((
      select jsonb_agg(jsonb_build_object('id', dp.id, 'name', p.full_name, 'phone', p.phone, 'status', dp.status) order by p.full_name)
      from public.delivery_partners dp join public.profiles p on p.id = dp.user_id where dp.deleted_at is null), '[]'::jsonb));
end $$;
revoke all on function public.admin_rider_deletion_requests(text) from public, anon;
grant execute on function public.admin_rider_deletion_requests(text) to authenticated;

/** A request the form could not match: staff say which rider it is about. Only while it is still pending. */
create or replace function public.admin_match_rider_deletion(p_id uuid, p_partner_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.rider_deletion_requests; dp public.delivery_partners;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into r from public.rider_deletion_requests where id = p_id for update;
  if r.id is null then raise exception 'RIDER_DELETE: This request no longer exists. Reload the page.'; end if;
  if r.status <> 'pending' then raise exception 'RIDER_DELETE: Only a request that is still waiting to be verified can be matched to a rider.'; end if;
  select * into dp from public.delivery_partners where id = p_partner_id;
  if dp.id is null then raise exception 'RIDER_NOT_FOUND'; end if;
  if dp.deleted_at is not null then raise exception 'RIDER_DELETED: This delivery partner account was deleted at the rider''s request and cannot be used again.'; end if;
  if exists (select 1 from public.rider_deletion_requests x where x.partner_id = dp.id and x.id <> r.id and x.status in ('pending', 'verified', 'processing')) then
    raise exception 'RIDER_DELETE: That rider already has a deletion request open. Reject this one as a duplicate.';
  end if;
  update public.rider_deletion_requests set partner_id = dp.id, matched_by = 'staff', updated_at = now() where id = r.id;
  perform public.audit('rider.deletion_matched', 'rider_deletion_requests', r.id::text, jsonb_build_object('partner_id', r.partner_id), jsonb_build_object('partner_id', dp.id));
  return jsonb_build_object('ok', true, 'partner_id', dp.id);
end $$;
revoke all on function public.admin_match_rider_deletion(uuid, uuid) from public, anon;
grant execute on function public.admin_match_rider_deletion(uuid, uuid) to authenticated;

/**
 * Staff confirm that the request really comes from the rider: by calling the number ALREADY on the rider's
 * record (never the one typed in the form), in person, or because the rider showed the signed-in app.
 * Needs a matched rider and a note of at least 10 characters. Audited with who and when.
 */
create or replace function public.admin_verify_rider_deletion(p_id uuid, p_method text, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.rider_deletion_requests; dp public.delivery_partners; v_note text := btrim(coalesce(p_note, '')); v_phone text;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into r from public.rider_deletion_requests where id = p_id for update;
  if r.id is null then raise exception 'RIDER_DELETE: This request no longer exists. Reload the page.'; end if;
  if r.status in ('verified', 'processing', 'completed') then return jsonb_build_object('ok', true, 'already', true, 'status', r.status); end if;
  if r.status <> 'pending' then raise exception 'RIDER_DELETE: This request was closed, so it cannot be verified.'; end if;
  if r.partner_id is null then raise exception 'RIDER_DELETE_NO_MATCH: No delivery partner is matched to this request. Match it to a rider first, or reject it.'; end if;
  if coalesce(p_method, '') not in ('call_registered_number', 'in_person', 'app_session') then raise exception 'RIDER_DELETE: Choose how you confirmed it is the rider.'; end if;
  if length(v_note) < 10 then raise exception 'RIDER_DELETE: Write how you confirmed it (at least 10 characters).'; end if;
  select * into dp from public.delivery_partners where id = r.partner_id;
  if dp.id is null or dp.deleted_at is not null then raise exception 'RIDER_DELETED: This delivery partner account was deleted at the rider''s request and cannot be used again.'; end if;
  if p_method = 'call_registered_number' then
    select public._mobile10(phone) into v_phone from public.profiles where id = dp.user_id;
    if v_phone is null then raise exception 'RIDER_DELETE: This rider has no mobile number on record to call. Confirm in person instead.'; end if;
  end if;
  update public.rider_deletion_requests set status = 'verified', verified_at = now(), verified_by = auth.uid(), verified_via = p_method,
    verification_note = left(v_note, 500), updated_at = now() where id = r.id;
  perform public.audit('rider.deletion_verified', 'rider_deletion_requests', r.id::text, jsonb_build_object('status', r.status), jsonb_build_object('method', p_method, 'partner_id', dp.id));
  return jsonb_build_object('ok', true, 'already', false, 'status', 'verified');
end $$;
revoke all on function public.admin_verify_rider_deletion(uuid, text, text) from public, anon;
grant execute on function public.admin_verify_rider_deletion(uuid, text, text) to authenticated;

/** verified -> processing: staff are settling cash and payouts. The rider is set offline when nothing is in hand. */
create or replace function public.admin_start_rider_deletion(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.rider_deletion_requests; dp public.delivery_partners; v_closed int := 0;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into r from public.rider_deletion_requests where id = p_id for update;
  if r.id is null then raise exception 'RIDER_DELETE: This request no longer exists. Reload the page.'; end if;
  if r.status in ('processing', 'completed') then return jsonb_build_object('ok', true, 'already', true, 'status', r.status); end if;
  if r.status <> 'verified' then raise exception 'RIDER_DELETE: Confirm that the request comes from the rider before starting.'; end if;
  select * into dp from public.delivery_partners where id = r.partner_id for update;
  if dp.id is null or dp.deleted_at is not null then raise exception 'RIDER_DELETED: This delivery partner account was deleted at the rider''s request and cannot be used again.'; end if;
  if not exists (select 1 from public.delivery_assignments a where a.rider_id = dp.id and a.status in ('accepted', 'picked_up')) then
    update public.delivery_assignments set status = 'expired', responded_at = coalesce(responded_at, now()) where rider_id = dp.id and status = 'offered';
    get diagnostics v_closed = row_count;
    perform set_config('md.rider_availability', 'rpc', true);
    update public.delivery_partners set is_online = false, offline_after_deliveries = false, offline_after_at = null where id = dp.id and is_online;
    perform set_config('md.rider_availability', '', true);
  end if;
  update public.rider_deletion_requests set status = 'processing', started_at = now(), started_by = auth.uid(), updated_at = now() where id = r.id;
  perform public.audit('rider.deletion_started', 'rider_deletion_requests', r.id::text, jsonb_build_object('status', r.status), jsonb_build_object('partner_id', dp.id));
  if v_closed > 0 then begin perform public.dispatch_pending(); exception when others then null; end; end if;
  return jsonb_build_object('ok', true, 'already', false, 'status', 'processing', 'plan', public._rider_deletion_plan(dp.id));
end $$;
revoke all on function public.admin_start_rider_deletion(uuid) from public, anon;
grant execute on function public.admin_start_rider_deletion(uuid) to authenticated;

/** Closes a request without deleting anything. The reason is kept and, for a matched rider, shown in their app. */
create or replace function public.admin_reject_rider_deletion(p_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.rider_deletion_requests; v_reason text := btrim(coalesce(p_reason, '')); v_user uuid;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into r from public.rider_deletion_requests where id = p_id for update;
  if r.id is null then raise exception 'RIDER_DELETE: This request no longer exists. Reload the page.'; end if;
  if r.status = 'rejected' then return jsonb_build_object('ok', true, 'already', true, 'status', 'rejected'); end if;
  if r.status not in ('pending', 'verified', 'processing') then raise exception 'RIDER_DELETE: This request is already closed.'; end if;
  if length(v_reason) < 10 then raise exception 'RIDER_DELETE: Write why the request is rejected (at least 10 characters).'; end if;
  update public.rider_deletion_requests set status = 'rejected', rejected_at = now(), rejected_by = auth.uid(), reject_reason = left(v_reason, 500), updated_at = now() where id = r.id;
  perform public.audit('rider.deletion_rejected', 'rider_deletion_requests', r.id::text, jsonb_build_object('status', r.status), jsonb_build_object('partner_id', r.partner_id));
  -- Only a rider who asked from their own app is told: a web request may have been typed by someone else.
  if r.partner_id is not null and r.verified_via = 'app_session' then
    select user_id into v_user from public.delivery_partners where id = r.partner_id and deleted_at is null;
    perform public.notify_user(v_user, 'rider_deletion', 'Your account was not deleted',
      'Merta Deal closed your account deletion request. Open Profile to see why, or contact Merta Deal.', jsonb_build_object('request_id', r.id, 'url', '/rider/profile'));
  end if;
  return jsonb_build_object('ok', true, 'already', false, 'status', 'rejected');
end $$;
revoke all on function public.admin_reject_rider_deletion(uuid, text) from public, anon;
grant execute on function public.admin_reject_rider_deletion(uuid, text) to authenticated;

/**
 * Deletes the account. Only from verified / processing, only with no blocker (see _rider_deletion_plan);
 * a repeat on a completed request answers `already`. Everything happens in this one transaction: if any
 * step fails, nothing is deleted. Returns the summary and the storage files the caller must remove.
 */
create or replace function public.admin_execute_rider_deletion(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.rider_deletion_requests; dp public.delivery_partners; pr public.profiles;
  v_plan jsonb; v_blockers jsonb; v_keep jsonb; v_keep_after jsonb; v_label text; v_placeholder text; v_auth jsonb; v_files jsonb;
  v_phone text; v_email text; v_auth_email text; v_app_ids text[]; v_req_ids text[];
  v_gps int; v_notifs int; v_staff_notifs int; v_push int; v_addresses int; v_apps int; v_offers int; v_audit int; v_pref boolean := false; v_summary jsonb;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into r from public.rider_deletion_requests where id = p_id for update;
  if r.id is null then raise exception 'RIDER_DELETE: This request no longer exists. Reload the page.'; end if;
  if r.status = 'completed' then return jsonb_build_object('ok', true, 'already', true, 'mode', 'erased', 'summary', r.summary, 'files', coalesce(r.summary -> 'files' -> 'to_remove', '[]'::jsonb)); end if;
  if r.status not in ('verified', 'processing') then
    raise exception 'RIDER_DELETE: %', case when r.status = 'pending' then 'Confirm that the request comes from the rider before deleting anything.' else 'This request was closed. Nothing was deleted.' end;
  end if;
  if r.partner_id is null then raise exception 'RIDER_DELETE_NO_MATCH: No delivery partner is matched to this request.'; end if;
  select * into dp from public.delivery_partners where id = r.partner_id for update;
  if dp.id is null then raise exception 'RIDER_NOT_FOUND'; end if;
  if dp.deleted_at is not null then raise exception 'RIDER_DELETED: This delivery partner account was deleted at the rider''s request and cannot be used again.'; end if;
  select * into pr from public.profiles where id = dp.user_id for update;
  if pr.id is null then raise exception 'RIDER_NOT_FOUND'; end if;
  if pr.role in ('admin', 'super_admin') then
    raise exception 'RIDER_DELETE: This rider record belongs to a staff (admin) sign-in. Deleting it would lock that admin out. Remove the rider record from the admin account another way.';
  end if;
  -- The erase below ends the whole sign-in. It is only right for a sign-in that exists for delivering:
  -- an approved rider (the role becomes 'rider' on approval) who signs in with the email and password
  -- staff gave them. A rider record that sits on a shopping account (never approved, or approved on a
  -- mobile + OTP sign-in) is refused here: erasing it would delete the person's shopping account, which
  -- the public page promises is separate.
  if pr.role <> 'rider' then
    raise exception 'RIDER_DELETE: This delivery partner record was never approved, and it sits on a shopping account. Nothing was deleted: erasing it here would delete that shopping account. Reject this request and tell the developer, who can remove the rider record alone.';
  end if;
  if exists (select 1 from auth.users u where u.id = pr.id and coalesce(u.phone, '') <> '' and u.phone_confirmed_at is not null) then
    raise exception 'RIDER_DELETE: This rider signs in with a mobile number and OTP, which is also their shopping sign-in. Nothing was deleted: erasing it here would end their shopping account too. Tell the developer, who can separate the two first.';
  end if;

  v_plan := public._rider_deletion_plan(dp.id);
  v_blockers := v_plan -> 'blockers';
  if jsonb_array_length(v_blockers) > 0 then
    raise exception 'RIDER_DELETE_BLOCKED: %', (select string_agg(b ->> 'message', ' ') from jsonb_array_elements(v_blockers) b);
  end if;
  v_keep := v_plan -> 'keep';
  v_label := public._rider_deletion_label(dp.id);
  v_placeholder := 'deleted-rider-' || lower(left(replace(dp.id::text, '-', ''), 12)) || '@deleted.invalid';
  v_phone := public._mobile10(pr.phone);
  v_email := lower(nullif(btrim(pr.email), ''));
  select lower(u.email) into v_auth_email from auth.users u where u.id = pr.id;

  perform set_config('md.rider_deletion', 'rpc', true);

  -- 1. No offers stay open for this rider.
  update public.delivery_assignments set status = 'expired', responded_at = coalesce(responded_at, now()) where rider_id = dp.id and status = 'offered';
  get diagnostics v_offers = row_count;

  -- 2. Files to remove (read before the photo's address is cleared).
  v_files := public._rider_deletion_files(pr.id);

  -- 3. The sign-in.
  v_auth := public._rider_deletion_erase_sign_in(pr.id, v_placeholder);

  -- 4. The profile and the partner row become an anonymous shell.
  update public.profiles set full_name = v_label, phone = null, email = null, avatar_url = null, is_active = false, preferences = '{}'::jsonb, last_seen_at = null where id = pr.id;
  perform set_config('md.rider_availability', 'rpc', true);
  update public.delivery_partners set status = 'suspended', is_online = false, offline_after_deliveries = false, offline_after_at = null,
    vehicle_number = null, license_number = null, aadhaar_last4 = null, emergency_contact = null,
    current_lat = null, current_lng = null, last_location_at = null, last_seen_at = null, deleted_at = now()
  where id = dp.id;
  perform set_config('md.rider_availability', '', true);

  -- 5. Location history, devices, messages, saved addresses.
  delete from public.delivery_locations where rider_id = dp.id; get diagnostics v_gps = row_count;
  delete from public.push_subscriptions where user_id = pr.id; get diagnostics v_push = row_count;
  delete from public.notifications where user_id = pr.id; get diagnostics v_notifs = row_count;
  delete from public.addresses where user_id = pr.id; get diagnostics v_addresses = row_count;

  -- 6. The application(s) this person sent in, and every deletion request about them.
  select coalesce(array_agg(ra.id::text), '{}') into v_app_ids from public.rider_applications ra
  where ra.created_user_id = pr.id or (v_phone is not null and ra.phone = v_phone)
     or (v_email is not null and lower(ra.email) = v_email) or (v_auth_email is not null and lower(ra.email) = v_auth_email);
  delete from public.rider_applications where id::text = any (v_app_ids); get diagnostics v_apps = row_count;
  select coalesce(array_agg(x.id::text), '{}') into v_req_ids from public.rider_deletion_requests x where x.partner_id = dp.id;

  -- Staff alerts that carry this rider's id, an application's id or a request's id.
  delete from public.notifications n
  where n.type in ('rider_deletion', 'rider_unreachable', 'rider_application', 'rider_offline')
    and (n.data ->> 'rider_id' = dp.id::text or n.data ->> 'request_id' = any (v_req_ids) or n.data ->> 'application_id' = any (v_app_ids));
  get diagnostics v_staff_notifs = row_count;

  -- 7. Out of the preferred riders list.
  if exists (select 1 from public.settings s where s.key = 'dispatch_preferred_riders' and jsonb_typeof(s.value) = 'array' and s.value @> to_jsonb(array[dp.id::text])) then
    update public.settings s set value = coalesce((select jsonb_agg(e) from jsonb_array_elements(s.value) e where e #>> '{}' <> dp.id::text), '[]'::jsonb), updated_at = now()
    where s.key = 'dispatch_preferred_riders';
    v_pref := true;
  end if;

  -- 8. Proof that the records that must stay are all still there.
  v_keep_after := public._rider_deletion_plan(dp.id) -> 'keep';
  if v_keep_after is distinct from v_keep then
    raise exception 'RIDER_DELETE: A delivery or money record would have been lost (% became %). Nothing was deleted.', v_keep, v_keep_after;
  end if;

  -- 9. The requests about this rider keep their dates and decisions, not the typed name, contact or reason.
  update public.rider_deletion_requests set name = v_label, contact = null, contact_kind = null, reason = null, verification_note = null, updated_at = now()
  where partner_id = dp.id and id <> r.id;
  v_summary := jsonb_build_object(
    'mode', 'erased', 'label', v_label, 'partner_id', dp.id,
    'deleted', jsonb_build_object(
      'sign_in', 'erased', 'sessions', v_auth -> 'sessions', 'refresh_tokens', v_auth -> 'refresh_tokens', 'identities', v_auth -> 'identities', 'banned', v_auth -> 'banned',
      'profile', jsonb_build_array('name', 'mobile number', 'email address', 'photo', 'app preferences'),
      'partner', jsonb_build_array('vehicle number', 'licence number', 'Aadhaar last four digits', 'emergency contact', 'last known position'),
      'gps_points', v_gps, 'push_subscriptions', v_push, 'notifications', v_notifs, 'staff_alerts', v_staff_notifs, 'addresses', v_addresses,
      'applications', v_apps, 'open_offers_closed', v_offers, 'preferred_list', v_pref),
    'kept', v_keep,
    'kept_why', jsonb_build_object(
      'assignments', 'Delivery records and their times belong to the customers'' orders and to the shop''s accounts.',
      'earnings', 'Earnings and payouts are accounting records of money paid to the rider.',
      'payouts', 'Earnings and payouts are accounting records of money paid to the rider.',
      'cash_handovers', 'Cash collected from customers and handed over to the shop is an accounting record.',
      'cash_collections', 'Cash collected from customers and handed over to the shop is an accounting record.',
      'delivery_photos', 'A delivery photo is the customer''s proof that the order reached them.',
      'ratings', 'Ratings were written by customers; they no longer name the rider.'),
    'files', jsonb_build_object('to_remove', v_files, 'removed', '[]'::jsonb, 'left', v_files));
  update public.rider_deletion_requests set status = 'completed', processed_at = now(), processed_by = auth.uid(), name = v_label, contact = null, contact_kind = null, reason = null,
    verification_note = null, summary = v_summary, updated_at = now()
  where id = r.id;

  -- 10. The audit trail: personal keys out of the old rows, one new row for this deletion (no document numbers).
  v_audit := public._rider_deletion_scrub_audit(dp.id, pr.id, v_app_ids || v_req_ids);
  perform public.audit('rider.deletion_completed', 'delivery_partners', dp.id::text, null,
    jsonb_build_object('request_id', r.id, 'mode', 'erased', 'verified_via', r.verified_via, 'kept', v_keep, 'gps_points', v_gps, 'files', jsonb_array_length(v_files), 'audit_rows_scrubbed', v_audit));
  perform set_config('md.rider_deletion', '', true);

  if v_offers > 0 then begin perform public.dispatch_pending(); exception when others then null; end; end if;
  return jsonb_build_object('ok', true, 'already', false, 'mode', 'erased', 'summary', v_summary, 'files', v_files);
end $$;
revoke all on function public.admin_execute_rider_deletion(uuid) from public, anon;
grant execute on function public.admin_execute_rider_deletion(uuid) to authenticated;

/** After the caller tried to remove the files: which ones are really gone and which are left for a person to remove. */
create or replace function public.admin_record_rider_deletion_files(p_id uuid, p_removed jsonb, p_left jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.rider_deletion_requests; v_removed jsonb := case when jsonb_typeof(p_removed) = 'array' then p_removed else '[]'::jsonb end;
  v_left jsonb := case when jsonb_typeof(p_left) = 'array' then p_left else '[]'::jsonb end;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into r from public.rider_deletion_requests where id = p_id for update;
  if r.id is null or r.status <> 'completed' then raise exception 'RIDER_DELETE: Files are recorded only for a completed deletion.'; end if;
  update public.rider_deletion_requests
  set summary = jsonb_set(coalesce(summary, '{}'::jsonb), '{files}', jsonb_build_object('to_remove', coalesce(summary -> 'files' -> 'to_remove', '[]'::jsonb), 'removed', v_removed, 'left', v_left, 'recorded_at', now())), updated_at = now()
  where id = r.id;
  perform public.audit('rider.deletion_files', 'rider_deletion_requests', r.id::text, null, jsonb_build_object('removed', jsonb_array_length(v_removed), 'left', jsonb_array_length(v_left)));
  return jsonb_build_object('ok', true, 'removed', jsonb_array_length(v_removed), 'left', jsonb_array_length(v_left));
end $$;
revoke all on function public.admin_record_rider_deletion_files(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.admin_record_rider_deletion_files(uuid, jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Storage: an admin's own session may remove a profile photo
-- ---------------------------------------------------------------------------
-- Until now nobody but the service role could delete from the avatars bucket (0005 gave insert and update
-- to the owner only), so a deleted rider's photo could not be removed from the admin screen.
do $$
begin
  if not exists (select 1 from information_schema.schemata where schema_name = 'storage') then return; end if;
  execute 'drop policy if exists "admins remove avatars" on storage.objects';
  execute $q$create policy "admins remove avatars" on storage.objects for delete to authenticated using (bucket_id = 'avatars' and public.is_admin())$q$;
end $$;
