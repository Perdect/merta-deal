-- 0063: delivery OTP, second pass. Six digits, a keyed hash, limits per code and per person, and a trail.
--
-- 0059 made the door code a hashed, short-lived, per-assignment secret sent by SMS when the rider marks
-- "reached the customer" (or shown on the customer's own order screen). This migration tightens it:
--
--   * codes are 6 digits (secure_otp6: CSPRNG with rejection sampling, no modulo bias);
--   * a code is stored as HMAC-SHA256(salt:code) under a key kept in Supabase Vault
--     (`delivery_otp_hmac_key`), not as a plain salted SHA-256. A copy of the tables alone is not
--     enough to brute-force a code. Codes made before this migration (4 digits, sha256) still verify
--     until they expire (10 minutes);
--   * `otp_max_attempts` (5) now counts wrong tries on ONE code: the fifth wrong try spends that code and
--     a new one has to be sent (resend) or shown. Across all codes of an order the new
--     `delivery_otp_max_attempts_total` (10) locks it for support. A resend never resets the total;
--   * a rider who keeps typing wrong codes (any order) is paused: `delivery_otp_rider_wrong_limit`
--     wrong codes in `delivery_otp_rider_wrong_window_minutes`;
--   * one mobile number gets at most `delivery_otp_recipient_sms_per_hour` delivery-code SMS an hour,
--     whatever the order (counted on a keyed hash of the number, never the number);
--   * an online order whose payment the database does not hold as paid/authorised is not completed by
--     a code (PAYMENT_PENDING); cash on delivery still needs the rider's collection confirmation first;
--   * `delivery_otp_events`: one immutable row per request, send outcome, wrong try, spent code, lock,
--     completion, support completion and withdrawal. Never a code, never a number;
--   * the SMS claim also returns the order number, so the approved template can name the order.
-- Completion is unchanged: verify_delivery_otp (assigned rider, locks, code wiped before
-- _complete_delivery, a repeat answers `already`) or admin_confirm_delivery (admins, reason required).
-- Re-runnable.

-- ---------------------------------------------------------------------------
-- 1. Settings
-- ---------------------------------------------------------------------------
update public.settings
set label = 'Delivery OTP: wrong tries per code',
    description = 'Wrong tries allowed on one delivery OTP. After that the code stops working and a new one has to be sent (or shown on the customer''s order screen). The total for the whole order is set separately.'
where key = 'otp_max_attempts';

insert into public.settings (key, value, "group", label, description, is_public) values
  ('delivery_otp_max_attempts_total', '10', coalesce((select "group" from public.settings where key = 'otp_max_attempts'), 'delivery'),
   'Delivery OTP: wrong tries per order before it locks',
   'Wrong tries across every OTP sent for one order. When reached, no code completes the delivery and support has to complete it from the order page (with a reason). A resend never resets this.', false),
  ('delivery_otp_recipient_sms_per_hour', '5', coalesce((select "group" from public.settings where key = 'otp_max_attempts'), 'delivery'),
   'Delivery OTP: SMS per mobile number per hour',
   'At most this many delivery OTP SMS go to one mobile number in an hour, across all orders. Stops an SMS flood to one person.', false),
  ('delivery_otp_rider_wrong_limit', '10', coalesce((select "group" from public.settings where key = 'otp_max_attempts'), 'delivery'),
   'Delivery OTP: wrong codes a rider may type in the window',
   'A rider who types this many wrong delivery OTPs (any orders) within the window below has to wait before trying again.', false),
  ('delivery_otp_rider_wrong_window_minutes', '15', coalesce((select "group" from public.settings where key = 'otp_max_attempts'), 'delivery'),
   'Delivery OTP: rider wrong-code window (minutes)',
   'The window for the rider limit above.', false)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 2. The key (Vault) and the codes
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'delivery_otp_hmac_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'delivery_otp_hmac_key',
      'Merta Deal (0063): key for delivery OTP hashes. Read only by security-definer functions; never shown or logged.');
  end if;
end $$;

create or replace function public._delivery_otp_key()
returns text language plpgsql stable security definer set search_path = public, extensions as $$
declare k text;
begin
  select s.decrypted_secret into k from vault.decrypted_secrets s where s.name = 'delivery_otp_hmac_key' limit 1;
  if k is null or length(k) < 32 then raise exception 'OTP_KEY_MISSING'; end if;
  return k;
end $$;
revoke all on function public._delivery_otp_key() from public, anon, authenticated;

/** 0059's hash, kept only so a 4-digit code made before this migration still works until it expires. */
create or replace function public._delivery_code_hash_v1(p_salt text, p_code text)
returns text language sql immutable as $$
  select encode(sha256(convert_to(coalesce(p_salt, '') || ':' || coalesce(p_code, ''), 'UTF8')), 'hex');
$$;
revoke all on function public._delivery_code_hash_v1(text, text) from public, anon, authenticated;

/** HMAC-SHA256 of salt:code under the Vault key. */
create or replace function public._delivery_code_hash(p_salt text, p_code text)
returns text language sql stable security definer set search_path = public, extensions as $$
  select encode(extensions.hmac(coalesce(p_salt, '') || ':' || coalesce(p_code, ''), public._delivery_otp_key(), 'sha256'), 'hex');
$$;
revoke all on function public._delivery_code_hash(text, text) from public, anon, authenticated;

create or replace function public._delivery_code_matches(p_hash text, p_salt text, p_code text)
returns boolean language sql stable security definer set search_path = public as $$
  select p_hash is not null and p_code ~ '^[0-9]+$' and (
    p_hash = public._delivery_code_hash(p_salt, p_code)
    or (length(p_code) = 4 and p_hash = public._delivery_code_hash_v1(p_salt, p_code)));
$$;
revoke all on function public._delivery_code_matches(text, text, text) from public, anon, authenticated;

/** Keyed hash of a mobile number: lets the recipient limit count SMS per number without storing it. */
create or replace function public._delivery_recipient_key(p_mobile text)
returns text language sql stable security definer set search_path = public, extensions as $$
  select case when p_mobile is null then null else encode(extensions.hmac('mobile:' || p_mobile, public._delivery_otp_key(), 'sha256'), 'hex') end;
$$;
revoke all on function public._delivery_recipient_key(text) from public, anon, authenticated;

/** 6 digits from pgcrypto's CSPRNG; values at or above the last whole million of 2^32 are drawn again, so every code is equally likely. */
create or replace function public.secure_otp6()
returns text language plpgsql volatile set search_path = public, extensions as $$
declare v bigint;
begin
  loop
    v := ('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint;
    exit when v < 4294000000;
  end loop;
  return lpad((v % 1000000)::text, 6, '0');
end $$;
revoke all on function public.secure_otp6() from public, anon, authenticated;

alter table public.order_secrets add column if not exists code_attempts int not null default 0;
comment on column public.order_secrets.code_attempts is 'Wrong tries since the newest code was made (0063). otp_attempts is the total for the order and is never reset.';

-- ---------------------------------------------------------------------------
-- 3. The trail
-- ---------------------------------------------------------------------------
create table if not exists public.delivery_otp_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  assignment_id uuid,
  event text not null,
  actor text not null,              -- rider | customer | server | admin | system
  actor_id uuid,
  recipient_key text,               -- keyed hash of the number an SMS went to; never the number
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists delivery_otp_events_order_idx on public.delivery_otp_events (order_id, created_at);
create index if not exists delivery_otp_events_wrong_idx on public.delivery_otp_events (actor_id, created_at) where event = 'verify_wrong';
create index if not exists delivery_otp_events_recipient_idx on public.delivery_otp_events (recipient_key, created_at) where recipient_key is not null;
alter table public.delivery_otp_events enable row level security;
drop policy if exists delivery_otp_events_admin_read on public.delivery_otp_events;
create policy delivery_otp_events_admin_read on public.delivery_otp_events for select using (public.is_admin());
revoke insert, update, delete, truncate on public.delivery_otp_events from public, anon, authenticated;
revoke select on public.delivery_otp_events from anon;  -- admins read it through RLS; a signed-out visitor never needs it

create or replace function public._delivery_otp_events_immutable()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;  -- the order's own cascade
  raise exception 'OTP_EVENT_IMMUTABLE: delivery OTP records are never changed';
end $$;
drop trigger if exists delivery_otp_events_immutable_trg on public.delivery_otp_events;
create trigger delivery_otp_events_immutable_trg before update or delete on public.delivery_otp_events
  for each row execute function public._delivery_otp_events_immutable();

create or replace function public._delivery_otp_event(p_order_id uuid, p_assignment_id uuid, p_event text, p_actor text, p_detail jsonb default '{}'::jsonb, p_recipient_key text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.delivery_otp_events (order_id, assignment_id, event, actor, actor_id, recipient_key, detail)
  values (p_order_id, p_assignment_id, p_event, p_actor, auth.uid(), p_recipient_key, coalesce(p_detail, '{}'::jsonb));
$$;
revoke all on function public._delivery_otp_event(uuid, uuid, text, text, jsonb, text) from public, anon, authenticated;

/** Seconds this rider must wait before another try, 0 when free. */
create or replace function public._delivery_otp_rider_wait(p_uid uuid)
returns int language plpgsql stable security definer set search_path = public as $$
declare
  v_lim int := greatest(1, public.get_setting_num('delivery_otp_rider_wrong_limit', 10))::int;
  v_win int := greatest(1, public.get_setting_num('delivery_otp_rider_wrong_window_minutes', 15))::int;
  v_n int; v_oldest timestamptz;
begin
  if p_uid is null then return 0; end if;
  select count(*), min(x.created_at) into v_n, v_oldest
  from (select e.created_at from public.delivery_otp_events e
        where e.actor_id = p_uid and e.event = 'verify_wrong' and e.created_at > now() - make_interval(mins => v_win)
        order by e.created_at desc limit v_lim) x;
  if v_n < v_lim then return 0; end if;
  -- Free again when the oldest of the last `v_lim` wrong tries leaves the window.
  return greatest(1, ceil(extract(epoch from v_oldest + make_interval(mins => v_win) - now())))::int;
end $$;
revoke all on function public._delivery_otp_rider_wait(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Internal helpers (0059 bodies + the per-code counter + the trail)
-- ---------------------------------------------------------------------------
create or replace function public._delivery_otp_bind(p_order_id uuid, p_assignment_id uuid)
returns public.order_secrets language plpgsql security definer set search_path = public as $$
declare sec public.order_secrets;
begin
  insert into public.order_secrets (order_id) values (p_order_id) on conflict (order_id) do nothing;
  select * into sec from public.order_secrets where order_id = p_order_id for update;
  if sec.otp_assignment_id is distinct from p_assignment_id then
    update public.order_secrets
    set otp_assignment_id = p_assignment_id,
        sms_code_hash = null, sms_code_salt = null, sms_issued_at = null, sms_expires_at = null,
        app_code_hash = null, app_code_salt = null, app_issued_at = null, app_expires_at = null,
        sms_status = null, sms_status_at = null, sms_error = null, sms_phone_tail = null, sms_notification_id = null,
        sms_requests = 0, sms_requested_at = null, otp_consumed_at = null, code_attempts = 0
    where order_id = p_order_id returning * into sec;
  end if;
  return sec;
end $$;
revoke all on function public._delivery_otp_bind(uuid, uuid) from public, anon, authenticated;

create or replace function public._delivery_otp_request(p_assignment_id uuid, p_kind text)
returns boolean language plpgsql security definer set search_path = public as $$
declare a public.delivery_assignments; o public.orders; sec public.order_secrets; v_nid uuid;
begin
  select * into a from public.delivery_assignments where id = p_assignment_id;
  if a.id is null or a.status <> 'picked_up' then return false; end if;
  select * into o from public.orders where id = a.order_id;
  if o.id is null or o.status <> 'out_for_delivery' then return false; end if;
  sec := public._delivery_otp_bind(o.id, a.id);
  if p_kind = 'arrival' and sec.sms_requests > 0 then return false; end if;
  if sec.sms_status = 'queued' and sec.sms_notification_id is not null then
    update public.notification_deliveries set status = 'failed', updated_at = now(),
      error = 'The send was interrupted before the SMS panel answered.'
    where notification_id = sec.sms_notification_id and channel = 'sms' and status = 'queued';
  end if;
  insert into public.notifications (user_id, type, title, body, data, channels)
  values (o.user_id, 'delivery_code',
    case when p_kind = 'resend' then 'New delivery OTP requested' else 'Your delivery partner has arrived' end,
    case when p_kind = 'resend'
      then format('Your delivery partner asked for a new delivery OTP for order %s. Only the newest OTP works. Share it after you have received your items.', o.order_number)
      else format('Order %s is at your door. Check your items, then share the delivery OTP with the delivery partner. Open your order to see whether the SMS was sent, or to see the OTP there.', o.order_number) end,
    jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'assignment_id', a.id, 'kind', p_kind),
    '{in_app,push}')
  returning id into v_nid;
  update public.order_secrets
  set sms_status = 'pending', sms_status_at = now(), sms_error = null, sms_notification_id = v_nid,
      sms_requests = sms_requests + 1, sms_requested_at = now(),
      sms_code_hash = case when p_kind = 'resend' then null else sms_code_hash end,
      sms_code_salt = case when p_kind = 'resend' then null else sms_code_salt end,
      sms_expires_at = case when p_kind = 'resend' then null else sms_expires_at end
  where order_id = o.id;
  perform public._delivery_otp_event(o.id, a.id, 'requested', 'rider', jsonb_build_object('kind', p_kind, 'request', sec.sms_requests + 1));
  return true;
end $$;
revoke all on function public._delivery_otp_request(uuid, text) from public, anon, authenticated;

/** What the rider app may know about the code for one assignment. Never the code, never the number beyond its last two digits. */
create or replace function public._delivery_otp_state(p_assignment_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  a public.delivery_assignments; o public.orders; sec public.order_secrets; v_mine boolean; v_status text; v_wait int;
  v_max int := greatest(1, public.get_setting_num('otp_max_attempts', 5))::int;
  v_total int;
  v_cool int := greatest(0, public.get_setting_num('delivery_otp_resend_cooldown_seconds', 60))::int;
  v_resends int := greatest(0, public.get_setting_num('delivery_otp_max_resends', 3))::int;
  v_total_left int; v_code_left int; v_locked boolean;
begin
  v_total := greatest(v_max, public.get_setting_num('delivery_otp_max_attempts_total', 10))::int;
  select * into a from public.delivery_assignments where id = p_assignment_id;
  select * into o from public.orders where id = a.order_id;
  select * into sec from public.order_secrets where order_id = a.order_id;
  v_mine := coalesce(sec.otp_assignment_id = a.id, false);
  v_status := case when not v_mine then null
                   when sec.sms_status in ('pending', 'queued') and sec.sms_status_at < now() - interval '60 seconds' then 'failed'
                   else sec.sms_status end;
  v_wait := case when v_mine and sec.sms_requested_at is not null then greatest(0, ceil(v_cool - extract(epoch from now() - sec.sms_requested_at)))::int else 0 end;
  v_locked := coalesce(sec.otp_attempts, 0) >= v_total;
  v_total_left := greatest(v_total - coalesce(sec.otp_attempts, 0), 0);
  v_code_left := greatest(v_max - case when v_mine then coalesce(sec.code_attempts, 0) else 0 end, 0);
  return jsonb_build_object(
    'applies', coalesce(a.status = 'picked_up' and o.status = 'out_for_delivery', false),
    'arrived', a.arrived_customer_at is not null,
    'locked', v_locked,
    'code_length', 6,
    'attempts_left', least(v_code_left, v_total_left),
    'max_attempts', v_max,
    'total_attempts_left', v_total_left,
    'new_code_needed', v_mine and not v_locked and v_code_left = 0,
    'expiry_minutes', greatest(1, public.get_setting_num('delivery_otp_expiry_minutes', 10))::int,
    'sms', jsonb_build_object(
      'status', v_status,
      'at', case when v_mine then sec.sms_status_at end,
      'phone_tail', case when v_mine and v_status in ('queued', 'sent', 'failed') then sec.sms_phone_tail end,
      'live', v_mine and sec.sms_code_hash is not null and sec.sms_expires_at > now(),
      'expires_at', case when v_mine and sec.sms_code_hash is not null then sec.sms_expires_at end),
    'customer_has_code', v_mine and sec.app_code_hash is not null and sec.app_expires_at > now(),
    'resend', jsonb_build_object(
      'left', greatest(v_resends - greatest(case when v_mine then sec.sms_requests else 0 end - 1, 0), 0),
      'max', v_resends, 'cooldown_seconds', v_cool, 'retry_in_seconds', v_wait));
end $$;
revoke all on function public._delivery_otp_state(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Rider entry points
-- ---------------------------------------------------------------------------
create or replace function public.rider_delivery_otp_state(p_assignment_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare dp public.delivery_partners; a public.delivery_assignments;
begin
  select * into dp from public.delivery_partners where user_id = auth.uid();
  if dp.id is null then raise exception 'NOT_A_RIDER'; end if;
  select * into a from public.delivery_assignments where id = p_assignment_id;
  if a.id is null or a.rider_id <> dp.id then raise exception 'FORBIDDEN'; end if;
  return public._delivery_otp_state(a.id) || jsonb_build_object('wrong_limit_seconds', public._delivery_otp_rider_wait(auth.uid()));
end $$;
revoke all on function public.rider_delivery_otp_state(uuid) from public, anon;
grant execute on function public.rider_delivery_otp_state(uuid) to authenticated;

create or replace function public.rider_resend_delivery_otp(p_assignment_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  dp public.delivery_partners; a public.delivery_assignments; o public.orders; sec public.order_secrets; v_wait int;
  v_max int := greatest(1, public.get_setting_num('otp_max_attempts', 5))::int;
  v_total int;
  v_cool int := greatest(0, public.get_setting_num('delivery_otp_resend_cooldown_seconds', 60))::int;
  v_resends int := greatest(0, public.get_setting_num('delivery_otp_max_resends', 3))::int;
begin
  v_total := greatest(v_max, public.get_setting_num('delivery_otp_max_attempts_total', 10))::int;
  select * into dp from public.delivery_partners where user_id = auth.uid();
  if dp.id is null then raise exception 'NOT_A_RIDER'; end if;
  select * into a from public.delivery_assignments where id = p_assignment_id for update;
  if a.id is null or a.rider_id <> dp.id then raise exception 'FORBIDDEN'; end if;
  if a.status <> 'picked_up' then raise exception 'INVALID_STATE: %', a.status; end if;
  select * into o from public.orders where id = a.order_id for update;
  if o.status <> 'out_for_delivery' then raise exception 'INVALID_STATE: %', o.status; end if;
  if a.arrived_customer_at is null then return jsonb_build_object('ok', false, 'code', 'OTP_NOT_ARRIVED'); end if;
  sec := public._delivery_otp_bind(o.id, a.id);
  if sec.otp_attempts >= v_total then
    perform public._delivery_otp_event(o.id, a.id, 'resend_refused', 'rider', jsonb_build_object('code', 'OTP_LOCKED'));
    return jsonb_build_object('ok', false, 'code', 'OTP_LOCKED');
  end if;
  if sec.sms_status = 'pending' then return jsonb_build_object('ok', true, 'requested', false, 'state', public._delivery_otp_state(a.id)); end if;
  if sec.sms_status = 'queued' and sec.sms_status_at > now() - interval '60 seconds' then return jsonb_build_object('ok', false, 'code', 'OTP_SEND_IN_PROGRESS'); end if;
  if sec.sms_requests = 0 then
    perform public._delivery_otp_request(a.id, 'arrival');
    return jsonb_build_object('ok', true, 'requested', true, 'state', public._delivery_otp_state(a.id));
  end if;
  v_wait := greatest(0, ceil(v_cool - extract(epoch from now() - sec.sms_requested_at)))::int;
  if v_wait > 0 then return jsonb_build_object('ok', false, 'code', 'OTP_RESEND_WAIT', 'retry_in_seconds', v_wait); end if;
  if sec.sms_requests - 1 >= v_resends then
    perform public._delivery_otp_event(o.id, a.id, 'resend_refused', 'rider', jsonb_build_object('code', 'OTP_RESEND_LIMIT'));
    return jsonb_build_object('ok', false, 'code', 'OTP_RESEND_LIMIT');
  end if;
  perform public._delivery_otp_request(a.id, 'resend');
  return jsonb_build_object('ok', true, 'requested', true, 'state', public._delivery_otp_state(a.id));
end $$;
revoke all on function public.rider_resend_delivery_otp(uuid) from public, anon;
grant execute on function public.rider_resend_delivery_otp(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. The server's claim and record around one SMS
-- ---------------------------------------------------------------------------
create or replace function public.delivery_otp_claim(p_assignment_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.delivery_assignments; o public.orders; sec public.order_secrets;
  v_mobile text; v_code text; v_salt text; v_stop text; v_why text; v_event text; v_rkey text; v_sent int;
  v_max int := greatest(1, public.get_setting_num('otp_max_attempts', 5))::int;
  v_total int;
  v_exp int := greatest(1, public.get_setting_num('delivery_otp_expiry_minutes', 10))::int;
  v_per_hour int := greatest(1, public.get_setting_num('delivery_otp_recipient_sms_per_hour', 5))::int;
begin
  if auth.uid() is not null then raise exception 'FORBIDDEN'; end if;
  v_total := greatest(v_max, public.get_setting_num('delivery_otp_max_attempts_total', 10))::int;
  select * into a from public.delivery_assignments where id = p_assignment_id for update;
  if a.id is null then return jsonb_build_object('send', false, 'reason', 'not_found'); end if;
  select * into o from public.orders where id = a.order_id for update;
  select * into sec from public.order_secrets where order_id = a.order_id for update;
  if sec.order_id is null or sec.otp_assignment_id is distinct from a.id then return jsonb_build_object('send', false, 'reason', 'nothing_pending'); end if;
  if sec.sms_status = 'queued' then return jsonb_build_object('send', false, 'reason', 'in_flight'); end if;
  if sec.sms_status is distinct from 'pending' then return jsonb_build_object('send', false, 'reason', 'nothing_pending', 'status', sec.sms_status); end if;

  if a.status <> 'picked_up' or o.status <> 'out_for_delivery' then
    v_stop := 'failed'; v_event := 'sms_failed'; v_why := 'The delivery was no longer in progress when the code was due to be sent.';
  elsif a.arrived_customer_at is null then
    v_stop := 'failed'; v_event := 'sms_failed'; v_why := 'The rider had not reached the customer.';
  elsif sec.otp_attempts >= v_total then
    v_stop := 'failed'; v_event := 'sms_failed'; v_why := 'The delivery OTP is locked after too many wrong tries.';
  elsif not public.get_setting_bool('delivery_otp_sms_enabled', true) then
    v_stop := 'unavailable'; v_event := 'sms_unavailable'; v_why := 'Delivery OTP SMS is switched off in Settings.';
  else
    v_mobile := coalesce(public._indian_mobile(o.address_snapshot ->> 'phone'), public._indian_mobile((select p.phone from public.profiles p where p.id = o.user_id)));
    if v_mobile is null then
      v_stop := 'no_recipient'; v_event := 'no_recipient'; v_why := 'No Indian mobile number on the delivery address or on the customer''s profile.';
    else
      v_rkey := public._delivery_recipient_key(v_mobile);
      select count(*) into v_sent from public.delivery_otp_events where recipient_key = v_rkey and event = 'claimed' and created_at > now() - interval '1 hour';
      if v_sent >= v_per_hour then
        v_stop := 'failed'; v_event := 'recipient_limited'; v_why := format('This number already got %s delivery OTP SMS in the last hour.', v_sent);
      end if;
    end if;
  end if;
  if v_stop is not null then
    update public.order_secrets set sms_status = v_stop, sms_status_at = now(), sms_error = v_why where order_id = o.id;
    perform public._delivery_otp_log(sec.sms_notification_id, v_stop, null, v_why);
    perform public._delivery_otp_event(o.id, a.id, v_event, 'server', jsonb_build_object('why', v_why), v_rkey);
    return jsonb_build_object('send', false, 'reason', v_stop);
  end if;

  v_code := public.secure_otp6();
  v_salt := replace(gen_random_uuid()::text, '-', '');
  update public.order_secrets
  set sms_code_hash = public._delivery_code_hash(v_salt, v_code), sms_code_salt = v_salt, sms_issued_at = now(),
      sms_expires_at = now() + make_interval(mins => v_exp), code_attempts = 0,
      sms_status = 'queued', sms_status_at = now(), sms_error = null, sms_phone_tail = right(v_mobile, 2)
  where order_id = o.id;
  perform public._delivery_otp_log(sec.sms_notification_id, 'queued', null, null);
  perform public._delivery_otp_event(o.id, a.id, 'claimed', 'server', jsonb_build_object('expires_in_minutes', v_exp, 'phone_tail', right(v_mobile, 2)), v_rkey);
  -- The only place the SMS code is ever returned.
  return jsonb_build_object('send', true, 'code', v_code, 'mobile', v_mobile, 'order_number', o.order_number, 'expires_in_minutes', v_exp);
end $$;
revoke all on function public.delivery_otp_claim(uuid) from public, anon, authenticated;
grant execute on function public.delivery_otp_claim(uuid) to service_role;

create or replace function public.delivery_otp_record(p_assignment_id uuid, p_status text, p_provider_id text default null, p_error text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.delivery_assignments; sec public.order_secrets;
begin
  if auth.uid() is not null then raise exception 'FORBIDDEN'; end if;
  if p_status not in ('sent', 'failed', 'unavailable') then raise exception 'INVALID_STATUS: %', p_status; end if;
  select * into a from public.delivery_assignments where id = p_assignment_id;
  if a.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  select * into sec from public.order_secrets where order_id = a.order_id for update;
  if sec.order_id is null or sec.otp_assignment_id is distinct from a.id then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if sec.sms_status = 'sent' then return jsonb_build_object('ok', true, 'status', 'sent', 'already', true); end if;
  if (p_status = 'unavailable' and sec.sms_status is distinct from 'pending') or (p_status <> 'unavailable' and sec.sms_status is distinct from 'queued') then
    return jsonb_build_object('ok', false, 'reason', 'not_expected', 'status', sec.sms_status);
  end if;
  update public.order_secrets
  set sms_status = p_status, sms_status_at = now(), sms_error = case when p_status = 'sent' then null else left(p_error, 300) end,
      -- A failed or never-sent SMS leaves no code that nobody received.
      sms_code_hash = case when p_status = 'sent' then sms_code_hash end,
      sms_code_salt = case when p_status = 'sent' then sms_code_salt end,
      sms_expires_at = case when p_status = 'sent' then sms_expires_at end
  where order_id = a.order_id;
  perform public._delivery_otp_log(sec.sms_notification_id, p_status, case when p_status = 'sent' then p_provider_id end, case when p_status = 'sent' then null else p_error end);
  perform public._delivery_otp_event(a.order_id, a.id, 'sms_' || p_status, 'server',
    case when p_status = 'sent' then jsonb_build_object('provider_id', left(p_provider_id, 100)) else jsonb_build_object('error', left(p_error, 300)) end);
  return jsonb_build_object('ok', true, 'status', p_status, 'already', false);
end $$;
revoke all on function public.delivery_otp_record(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.delivery_otp_record(uuid, text, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 7. The customer's own order screen
-- ---------------------------------------------------------------------------
create or replace function public.customer_delivery_code(p_order_id uuid, p_reveal boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders; a public.delivery_assignments; sec public.order_secrets; v_code text; v_salt text; v_mine boolean; v_status text;
  v_max int := greatest(1, public.get_setting_num('otp_max_attempts', 5))::int;
  v_total int;
  v_exp int := greatest(1, public.get_setting_num('delivery_otp_expiry_minutes', 10))::int;
begin
  v_total := greatest(v_max, public.get_setting_num('delivery_otp_max_attempts_total', 10))::int;
  select * into o from public.orders where id = p_order_id;
  if o.id is null or auth.uid() is null or o.user_id <> auth.uid() then raise exception 'FORBIDDEN'; end if;
  if o.status <> 'out_for_delivery' then return jsonb_build_object('available', false); end if;
  select * into a from public.delivery_assignments where order_id = o.id and status = 'picked_up' order by created_at desc limit 1;
  if a.id is null then return jsonb_build_object('available', false); end if;

  if coalesce(p_reveal, false) then
    sec := public._delivery_otp_bind(o.id, a.id);
    if sec.otp_attempts < v_total then
      v_code := public.secure_otp6();
      v_salt := replace(gen_random_uuid()::text, '-', '');
      update public.order_secrets
      set app_code_hash = public._delivery_code_hash(v_salt, v_code), app_code_salt = v_salt, app_issued_at = now(),
          app_expires_at = now() + make_interval(mins => v_exp), code_attempts = 0
      where order_id = o.id;
      perform public._delivery_otp_event(o.id, a.id, 'app_code_shown', 'customer', jsonb_build_object('expires_in_minutes', v_exp));
    end if;
  end if;

  select * into sec from public.order_secrets where order_id = o.id;
  v_mine := coalesce(sec.otp_assignment_id = a.id, false);
  v_status := case when not v_mine then null
                   when sec.sms_status in ('pending', 'queued') and sec.sms_status_at < now() - interval '60 seconds' then 'failed'
                   else sec.sms_status end;
  return jsonb_build_object(
    'available', true,
    'order_number', o.order_number,
    'arrived', a.arrived_customer_at is not null,
    'locked', coalesce(sec.otp_attempts, 0) >= v_total,
    'code_length', 6,
    'expiry_minutes', v_exp,
    'sms', jsonb_build_object(
      'status', v_status,
      'at', case when v_mine then sec.sms_status_at end,
      'phone_tail', case when v_mine and v_status in ('queued', 'sent') then sec.sms_phone_tail end,
      'live', v_mine and sec.sms_code_hash is not null and sec.sms_expires_at > now()),
    'app', jsonb_build_object(
      'live', v_mine and sec.app_code_hash is not null and sec.app_expires_at > now(),
      'issued_at', case when v_mine then sec.app_issued_at end,
      'expires_at', case when v_mine then sec.app_expires_at end),
    'code', v_code);
end $$;
revoke all on function public.customer_delivery_code(uuid, boolean) from public, anon;
grant execute on function public.customer_delivery_code(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Verification and completion
-- ---------------------------------------------------------------------------
/**
 * Refusals (nothing delivered), in the order they are checked:
 *   OTP_LOCKED        the order's total of wrong tries is used up: support completes it
 *   OTP_RATE_LIMITED  this rider typed too many wrong codes recently (retry_in_seconds; nothing counted)
 *   PAYMENT_PENDING   an online order the database does not hold as paid (nothing counted)
 *   CASH_NOT_CONFIRMED cash on delivery without the rider's collection confirmation (nothing counted)
 *   OTP_NOT_ISSUED / OTP_EXPIRED  no live code for this assignment (nothing counted; new_code_needed says
 *                     the last code was spent by wrong tries)
 *   OTP_INCORRECT     counted on the code and on the order; the code's last try spends it
 * A match wipes every code, then completes the delivery in the same transaction. A repeat after success
 * answers `already: true`.
 */
create or replace function public.verify_delivery_otp(p_assignment_id uuid, p_otp text, p_cash_collected boolean default false, p_upi_collected boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.delivery_assignments; dp public.delivery_partners; o public.orders; sec public.order_secrets; v_points int; v_wait int;
  v_upi boolean := coalesce(p_upi_collected, false); v_cash boolean := coalesce(p_cash_collected, false);
  v_in text := regexp_replace(coalesce(p_otp, ''), '\D', '', 'g');
  v_max int := greatest(1, public.get_setting_num('otp_max_attempts', 5))::int;
  v_total int;
  v_mine boolean; v_sms boolean; v_app boolean; v_which text; v_total_left int; v_code_left int; v_spent boolean;
begin
  v_total := greatest(v_max, public.get_setting_num('delivery_otp_max_attempts_total', 10))::int;
  select * into dp from public.delivery_partners where user_id = auth.uid();
  if dp.id is null then raise exception 'NOT_A_RIDER'; end if;
  -- Lock the assignment first: concurrent or repeated submissions run one after another.
  select * into a from public.delivery_assignments where id = p_assignment_id for update;
  if a.id is null or a.rider_id <> dp.id then raise exception 'FORBIDDEN'; end if;
  if a.status = 'delivered' then return jsonb_build_object('ok', true, 'status', 'delivered', 'already', true, 'reward_points', 0); end if;
  if a.status <> 'picked_up' then raise exception 'INVALID_STATE: %', a.status; end if;
  select * into o from public.orders where id = a.order_id for update;
  if o.status <> 'out_for_delivery' then raise exception 'INVALID_STATE: %', o.status; end if;
  insert into public.order_secrets (order_id) values (o.id) on conflict (order_id) do nothing;
  select * into sec from public.order_secrets where order_id = o.id for update;
  v_mine := coalesce(sec.otp_assignment_id = a.id, false);
  v_total_left := greatest(v_total - sec.otp_attempts, 0);
  v_code_left := least(greatest(v_max - case when v_mine then sec.code_attempts else 0 end, 0), v_total_left);

  if sec.otp_attempts >= v_total then
    return jsonb_build_object('ok', false, 'locked', true, 'code', 'OTP_LOCKED', 'attempts_left', 0, 'reason', 'Too many wrong OTPs. Contact Merta Deal support to complete this delivery.');
  end if;
  v_wait := public._delivery_otp_rider_wait(auth.uid());
  if v_wait > 0 then
    perform public._delivery_otp_event(o.id, a.id, 'rate_limited', 'rider', jsonb_build_object('retry_in_seconds', v_wait));
    return jsonb_build_object('ok', false, 'code', 'OTP_RATE_LIMITED', 'retry_in_seconds', v_wait, 'attempts_left', v_code_left, 'locked', false,
      'reason', format('Too many wrong OTPs. Try again in %s.', public._minutes_words(greatest(1, ceil(v_wait / 60.0)::int))));
  end if;
  if o.payment_method <> 'cod' and o.payment_status not in ('paid', 'authorized') then
    perform public._delivery_otp_event(o.id, a.id, 'payment_pending', 'rider', jsonb_build_object('payment_method', o.payment_method, 'payment_status', o.payment_status));
    return jsonb_build_object('ok', false, 'code', 'PAYMENT_PENDING', 'attempts_left', v_code_left, 'locked', false,
      'reason', 'The online payment for this order is not confirmed. Do not hand over yet: call Merta Deal support.');
  end if;
  if v_upi and o.payment_method <> 'cod' then v_upi := false; end if;
  if v_upi and (v_cash or not public.get_setting_bool('upi_on_delivery_enabled', false)) then
    return jsonb_build_object('ok', false, 'needs_cash', true, 'code', 'CASH_NOT_CONFIRMED', 'attempts_left', v_code_left, 'reason', 'Choose either cash or UPI.');
  end if;
  if o.payment_method = 'cod' and not v_cash and not v_upi then
    return jsonb_build_object('ok', false, 'needs_cash', true, 'code', 'CASH_NOT_CONFIRMED', 'attempts_left', v_code_left,
      'reason', format('Collect ₹%s and confirm it before entering the OTP.', to_char(o.total, 'FM9999990.00')));
  end if;

  v_sms := v_mine and sec.sms_code_hash is not null and sec.sms_expires_at > now();
  v_app := v_mine and sec.app_code_hash is not null and sec.app_expires_at > now();
  if not (v_sms or v_app) then
    v_spent := v_mine and sec.code_attempts >= v_max;
    perform public._delivery_otp_event(o.id, a.id,
      case when v_mine and (sec.sms_issued_at is not null or sec.app_issued_at is not null) then 'verify_expired' else 'verify_not_issued' end, 'rider', '{}'::jsonb);
    return jsonb_build_object('ok', false, 'attempts_left', case when v_spent then 0 else v_code_left end, 'locked', false, 'new_code_needed', v_spent,
      'code', case when v_mine and (sec.sms_issued_at is not null or sec.app_issued_at is not null) then 'OTP_EXPIRED' else 'OTP_NOT_ISSUED' end,
      'reason', case when v_spent then 'This OTP has had too many wrong tries. Send a new one.'
                     when v_mine and (sec.sms_issued_at is not null or sec.app_issued_at is not null) then 'This OTP has expired. Send a new one, or ask the customer to open their order in Merta Deal.'
                     else 'No OTP has been sent yet. Send it, or ask the customer to open their order in Merta Deal.' end);
  end if;

  v_which := case when v_sms and public._delivery_code_matches(sec.sms_code_hash, sec.sms_code_salt, v_in) then 'sms'
                  when v_app and public._delivery_code_matches(sec.app_code_hash, sec.app_code_salt, v_in) then 'app' end;
  if length(v_in) not in (4, 6) or v_which is null then
    update public.order_secrets set otp_attempts = otp_attempts + 1, code_attempts = code_attempts + 1 where order_id = o.id;
    v_total_left := greatest(v_total - (sec.otp_attempts + 1), 0);
    v_code_left := least(greatest(v_max - (sec.code_attempts + 1), 0), v_total_left);
    perform public._delivery_otp_event(o.id, a.id, 'verify_wrong', 'rider', jsonb_build_object('attempts_left', v_code_left, 'total_left', v_total_left));
    if v_total_left = 0 then
      update public.order_secrets
      set sms_code_hash = null, sms_code_salt = null, sms_expires_at = null, app_code_hash = null, app_code_salt = null, app_expires_at = null
      where order_id = o.id;
      perform public._delivery_otp_event(o.id, a.id, 'locked', 'system', jsonb_build_object('attempts', sec.otp_attempts + 1));
      perform public.audit('delivery.otp_locked', 'orders', o.id::text, null, jsonb_build_object('assignment_id', a.id, 'rider_id', dp.id, 'attempts', sec.otp_attempts + 1));
      perform public.notify_admins('delivery_failed', 'Delivery code locked: ' || o.order_number,
        'Too many wrong delivery OTPs were entered for this order. Confirm the handover with the customer, then complete it from the order page.',
        jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'assignment_id', a.id));
    elsif v_code_left = 0 then
      -- This code is spent; the order's remaining tries need a new one.
      update public.order_secrets
      set sms_code_hash = null, sms_code_salt = null, sms_expires_at = null, app_code_hash = null, app_code_salt = null, app_expires_at = null
      where order_id = o.id;
      perform public._delivery_otp_event(o.id, a.id, 'code_spent', 'system', jsonb_build_object('total_left', v_total_left));
    end if;
    return jsonb_build_object('ok', false, 'code', 'OTP_INCORRECT', 'reason', 'Incorrect OTP',
      'attempts_left', v_code_left, 'locked', v_total_left = 0, 'new_code_needed', v_total_left > 0 and v_code_left = 0);
  end if;

  -- Single use: every code is gone before anything else happens.
  update public.order_secrets
  set sms_code_hash = null, sms_code_salt = null, sms_expires_at = null, app_code_hash = null, app_code_salt = null, app_expires_at = null, otp_consumed_at = now()
  where order_id = o.id;
  v_points := public._complete_delivery(a.id, 'otp');
  if v_upi then
    update public.cod_collections set collected_mode = 'upi' where order_id = o.id;
    perform public.notify_admins('upi_to_confirm', 'Check UPI for ' || o.order_number, format('Rider recorded ₹%s by UPI. Confirm it in your bank.', to_char(o.total, 'FM9999990.00')), jsonb_build_object('order_id', o.id, 'url', '/admin/payments'));
  end if;
  perform public._delivery_otp_event(o.id, a.id, 'completed', 'rider', jsonb_build_object('via', 'otp', 'which', v_which,
    'payment_method', o.payment_method, 'cash_collected', o.payment_method = 'cod' and not v_upi and v_cash, 'upi_collected', v_upi,
    'amount', case when o.payment_method = 'cod' then o.total end));
  return jsonb_build_object('ok', true, 'status', 'delivered', 'reward_points', v_points);
end $$;
revoke execute on function public.verify_delivery_otp(uuid, text, boolean, boolean) from public, anon;
grant execute on function public.verify_delivery_otp(uuid, text, boolean, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Withdrawal, now with a trail row
-- ---------------------------------------------------------------------------
create or replace function public._delivery_otp_withdraw()
returns trigger language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if tg_table_name = 'orders' then
    update public.order_secrets
    set sms_code_hash = null, sms_code_salt = null, sms_expires_at = null, app_code_hash = null, app_code_salt = null, app_expires_at = null
    where order_id = new.id and (sms_code_hash is not null or app_code_hash is not null);
    get diagnostics n = row_count;
    if n > 0 then perform public._delivery_otp_event(new.id, null, 'withdrawn', 'system', jsonb_build_object('why', 'order_' || new.status)); end if;
  else
    update public.order_secrets
    set sms_code_hash = null, sms_code_salt = null, sms_expires_at = null, app_code_hash = null, app_code_salt = null, app_expires_at = null
    where order_id = new.order_id and otp_assignment_id = new.id and (sms_code_hash is not null or app_code_hash is not null);
    get diagnostics n = row_count;
    if n > 0 then perform public._delivery_otp_event(new.order_id, new.id, 'withdrawn', 'system', jsonb_build_object('why', 'assignment_' || new.status)); end if;
  end if;
  return null;
end $$;
revoke all on function public._delivery_otp_withdraw() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 10. Support completion (0021 body + the trail)
-- ---------------------------------------------------------------------------
create or replace function public.admin_confirm_delivery(p_order_id uuid, p_reason text, p_cash_collected boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.orders; a public.delivery_assignments; v_reason text := trim(coalesce(p_reason, ''));
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if length(v_reason) < 10 then raise exception 'REASON_REQUIRED: Describe how the handover was confirmed with the customer (at least 10 characters).'; end if;
  select * into o from public.orders where id = p_order_id for update;
  if o.id is null then raise exception 'ORDER_NOT_FOUND'; end if;
  select * into a from public.delivery_assignments where order_id = o.id and status in ('picked_up','delivered') order by created_at desc limit 1 for update;
  if a.id is null then raise exception 'NO_ACTIVE_DELIVERY: The rider has not picked up this order.'; end if;
  if a.status = 'delivered' then return jsonb_build_object('ok', true, 'already', true); end if;
  if exists (select 1 from public.delivery_partners where id = a.rider_id and user_id = auth.uid()) then
    raise exception 'FORBIDDEN: The rider on this order cannot confirm their own delivery.';
  end if;
  if o.payment_method = 'cod' and not coalesce(p_cash_collected, false) then
    raise exception 'CASH_NOT_CONFIRMED: Confirm with the rider that the full cash amount was collected.';
  end if;
  update public.order_secrets
  set sms_code_hash = null, sms_code_salt = null, sms_expires_at = null, app_code_hash = null, app_code_salt = null, app_expires_at = null
  where order_id = o.id;
  perform public._complete_delivery(a.id, 'support');
  insert into public.audit_logs (actor_id, actor_role, action, entity, entity_id, before_data, after_data)
  values (auth.uid(), (select role from public.profiles where id = auth.uid()), 'delivery.confirm_without_otp', 'order', o.id::text,
          jsonb_build_object('status', o.status, 'assignment_id', a.id, 'rider_id', a.rider_id),
          jsonb_build_object('status', 'delivered', 'reason', v_reason, 'cash_collected', coalesce(p_cash_collected, false)));
  perform public._delivery_otp_event(o.id, a.id, 'support_completed', 'admin',
    jsonb_build_object('reason', left(v_reason, 500), 'cash_collected', coalesce(p_cash_collected, false), 'by', public._actor_name()));
  return jsonb_build_object('ok', true, 'status', 'delivered');
end $$;
revoke all on function public.admin_confirm_delivery(uuid, text, boolean) from public, anon;
grant execute on function public.admin_confirm_delivery(uuid, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 11. What the admin order page reads
-- ---------------------------------------------------------------------------
create or replace function public.admin_delivery_otp_events(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare sec public.order_secrets; v_max int; v_total int; v_resends int;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  v_max := greatest(1, public.get_setting_num('otp_max_attempts', 5))::int;
  v_total := greatest(v_max, public.get_setting_num('delivery_otp_max_attempts_total', 10))::int;
  v_resends := greatest(0, public.get_setting_num('delivery_otp_max_resends', 3))::int;
  select * into sec from public.order_secrets where order_id = p_order_id;
  return jsonb_build_object(
    'events', (select coalesce(jsonb_agg(jsonb_build_object('at', e.created_at, 'event', e.event, 'actor', e.actor, 'detail', e.detail) order by e.created_at, e.id), '[]'::jsonb)
               from public.delivery_otp_events e where e.order_id = p_order_id),
    'summary', jsonb_build_object(
      'sms_status', sec.sms_status, 'sms_at', sec.sms_status_at,
      'attempts_total', coalesce(sec.otp_attempts, 0), 'attempts_left_total', greatest(v_total - coalesce(sec.otp_attempts, 0), 0),
      'locked', coalesce(sec.otp_attempts, 0) >= v_total,
      'requests', coalesce(sec.sms_requests, 0), 'resends_left', greatest(v_resends - greatest(coalesce(sec.sms_requests, 0) - 1, 0), 0)));
end $$;
revoke all on function public.admin_delivery_otp_events(uuid) from public, anon;
grant execute on function public.admin_delivery_otp_events(uuid) to authenticated;
