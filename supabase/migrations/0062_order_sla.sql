-- ============================================================================
-- 0062: order timing. New, active, delayed and old orders, with nothing left to drift.
--
-- Until now the only clock on an order was `promised_at`, and the only thing that acted on time was the
-- unpaid-order expiry. An order could sit in packing for 17 hours with a red pill and nothing else.
--
-- What this adds (everything is read from `settings`, group "order_timing"; nothing is hard-coded):
--   * A target per stage: payment check, acceptance, packing, waiting for a rider, delivery.
--   * _order_sla_eval(): the one place that works out each open order's stage, when that stage began,
--     when it is due, how late it is and who it is waiting on, from the order's real timestamps. A
--     scheduled order's clock never starts before its slot (wholesale orders are scheduled orders).
--   * order_sla_sweep(): runs from run_order_housekeeping() (pg_cron every minute, or
--     /api/cron/housekeeping). It marks late orders on the row (so Realtime moves the admin list),
--     tells admins once per order + stage + crossing, tells the assigned rider once when a delivery is
--     late, tells the customer once when the promised time has passed or a payment is still due, and
--     flags an order for a person's decision when it has been late for too long.
--   * order_sla_events: one immutable row per automated decision, with the facts it was based on. Its
--     unique key (order, event) is what makes every alert send once: a retry inserts nothing.
--   * Automatic cancellation stays narrow. The rule that already existed (an online or UPI order that was
--     never paid and never claimed, after payment_pending_minutes) keeps working, now with a switch and
--     an audit row. One new rule, OFF by default: a cash order nobody ever confirmed. Both have nothing
--     to refund and nothing in progress, and both go through cancel_order(), so stock, rider offers,
--     referral credits and the customer's notice are handled exactly as in a manual cancel. Everything
--     else (paid, claimed, confirmed, packed, with a rider, wholesale) is flagged for review, never
--     cancelled.
--
-- Nothing here marks an order delivered, moves money or changes a bill. Idempotent (safe to re-run).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Settings
-- ---------------------------------------------------------------------------
insert into public.settings (key, value, "group", label, description, is_public) values
  ('order_sla_enabled', 'true', 'order_timing', 'Watch orders for delays',
   'On: every open order is checked each minute against the targets below; late orders are marked, the right people are told once, and orders late for too long are flagged for a decision. Off: nothing is marked, sent or flagged (unpaid-order expiry is a separate switch below).', false),
  ('order_sla_payment_check_minutes', '10', 'order_timing', 'Check a claimed UPI payment within (minutes)',
   'After a customer says they have paid by UPI, how long you have to find the payment in the bank and mark it received. 0 = no target.', false),
  ('order_sla_accept_minutes', '5', 'order_timing', 'Accept a new order within (minutes)',
   'Applies to an order that is waiting for you: one that was not confirmed automatically, or any new order while "New orders must be accepted by an admin" is on. 0 = no target.', false),
  ('order_sla_packing_minutes', '15', 'order_timing', 'Pack an order within (minutes)',
   'From the moment the order is confirmed (or accepted) until you tap Packed. 0 = no target.', false),
  ('order_sla_rider_wait_minutes', '10', 'order_timing', 'A packed order gets a rider within (minutes)',
   'From Packed until a rider accepts the delivery. 0 = no target.', false),
  ('order_sla_delivery_minutes', '25', 'order_timing', 'Deliver within (minutes of the rider accepting)',
   'From the rider accepting until the delivery code is entered at the door. Covers collecting the bag and the ride. 0 = no target.', false),
  ('order_sla_alert_admins', 'true', 'order_timing', 'Tell admins when an order goes past a target',
   'One notification per order and stage, sent to every active admin. Off: late orders are still marked and listed, nobody is notified.', false),
  ('order_sla_alert_rider', 'true', 'order_timing', 'Tell the rider when their delivery is late',
   'One notification to the rider who holds the order when it passes the delivery target.', false),
  ('order_sla_customer_delay_minutes', '10', 'order_timing', 'Tell the customer when the order is this late (minutes)',
   'Minutes past the promised time before the customer gets one "running late" message and sees a delay line on their order page. No new time is promised. An order that is already old (see below) is not messaged; it is flagged for you instead. 0 = never.', false),
  ('order_sla_payment_reminder_minutes', '10', 'order_timing', 'Remind the customer to pay after (minutes)',
   'One reminder for an online or UPI order that is still unpaid and unclaimed. 0 = no reminder.', false),
  ('order_sla_review_minutes', '60', 'order_timing', 'Flag for a decision when late by (minutes)',
   'An order this far past its target is marked "needs a decision" and admins are told once. It is never cancelled by this; a person decides. 0 = never flag.', false),
  ('order_sla_stale_minutes', '180', 'order_timing', 'An open order is "old" after (minutes)',
   'An order still open this long after it was placed (or after its slot began) is listed under Old · still open and flagged for a decision. 0 = no old list.', false),
  ('order_auto_cancel_unpaid', 'true', 'order_timing', 'Cancel unpaid online orders automatically',
   'On (as it has worked until now): an online or UPI order whose payment never arrived is cancelled after "Cancel unpaid online orders after (minutes)" under Payments, and its stock released. Nothing was paid, so nothing is refunded. A UPI order the customer has marked as paid is never cancelled automatically. Off: such orders wait and are flagged for a decision.', false),
  ('order_auto_cancel_unaccepted', 'false', 'order_timing', 'Cancel cash orders nobody confirmed',
   'Off by default. On: a cash-on-delivery order that is still only "placed" (never confirmed, never accepted, nothing packed, no rider) is cancelled after the minutes below, its stock released and the customer told. Does nothing while orders are confirmed automatically. Paid, confirmed, packed, wholesale and on-the-way orders are never cancelled automatically.', false),
  ('order_auto_cancel_unaccepted_minutes', '120', 'order_timing', 'Cancel an unconfirmed cash order after (minutes)',
   'Only used when "Cancel cash orders nobody confirmed" is on. Counted from when the order was placed, or from the start of its slot for a scheduled order.', false)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Markers on the order (written only by the sweep and the functions below)
-- ---------------------------------------------------------------------------
alter table public.orders add column if not exists late_stage text;
alter table public.orders add column if not exists late_since timestamptz;
alter table public.orders add column if not exists delayed_at timestamptz;
alter table public.orders add column if not exists review_reason text;
alter table public.orders add column if not exists review_at timestamptz;
comment on column public.orders.late_stage is 'Stage the order is overdue in right now (payment | acceptance | packing | rider | delivery); null when on time. Maintained by order_sla_sweep (0062).';
comment on column public.orders.late_since is 'The deadline it crossed (stage target or promised time, whichever came first). Null when on time.';
comment on column public.orders.delayed_at is 'When the order was first found past its promised time by the configured grace; the customer''s delay line reads this.';
comment on column public.orders.review_reason is 'Why the order needs a person''s decision (it was too late for too long and is not safe to cancel automatically). Null when none.';
create index if not exists orders_late_idx on public.orders (late_since) where late_since is not null;
create index if not exists orders_review_idx on public.orders (review_at) where review_at is not null;

-- A status change answers the question the markers were asking: they are cleared at once and the next
-- sweep works them out again for the new stage. `delayed_at` stays as history.
create or replace function public._orders_sla_reset()
returns trigger language plpgsql as $$
begin
  if new.status is distinct from old.status then
    new.late_stage := null; new.late_since := null; new.review_reason := null; new.review_at := null;
  end if;
  return new;
end $$;
drop trigger if exists orders_sla_reset_trg on public.orders;
create trigger orders_sla_reset_trg before update of status on public.orders for each row execute function public._orders_sla_reset();

-- ---------------------------------------------------------------------------
-- 3. Audit trail of automated decisions (immutable; admins read it)
-- ---------------------------------------------------------------------------
create table if not exists public.order_sla_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  order_number text not null,
  event_key text not null,          -- one row per order + event: this is the de-duplication
  rule text not null,               -- late | review | stale | customer_delay | payment_reminder | auto_cancel | review_cleared
  stage text,
  decision text not null,           -- what was done: notified_admins, flagged_review, cancelled, recorded, ...
  facts jsonb not null default '{}'::jsonb,
  actor text not null default 'system',
  actor_id uuid,
  created_at timestamptz not null default now(),
  unique (order_id, event_key)
);
create index if not exists order_sla_events_created_idx on public.order_sla_events (created_at desc);
alter table public.order_sla_events enable row level security;
drop policy if exists order_sla_events_admin_read on public.order_sla_events;
create policy order_sla_events_admin_read on public.order_sla_events for select using (public.is_admin());
revoke insert, update, delete, truncate on public.order_sla_events from anon, authenticated;

-- Rows are never edited or removed. The one exception is the cascade when the order itself is deleted
-- (pg_trigger_depth() is 1 for a direct statement and 2 inside the foreign key's own action).
create or replace function public.order_sla_events_immutable()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'SLA_EVENT_IMMUTABLE: order timing records are never changed';
end $$;
drop trigger if exists order_sla_events_immutable_trg on public.order_sla_events;
create trigger order_sla_events_immutable_trg before update or delete on public.order_sla_events
for each row execute function public.order_sla_events_immutable();

-- When the sweep last ran and how it went: the admin screen shows this instead of assuming it is running.
create table if not exists public.order_sla_state (
  id boolean primary key default true check (id),
  last_run_at timestamptz,
  last_result jsonb,
  last_error text,
  last_error_at timestamptz
);
insert into public.order_sla_state (id) values (true) on conflict (id) do nothing;
alter table public.order_sla_state enable row level security;
drop policy if exists order_sla_state_admin_read on public.order_sla_state;
create policy order_sla_state_admin_read on public.order_sla_state for select using (public.is_admin());
revoke insert, update, delete, truncate on public.order_sla_state from anon, authenticated;

/** Records one decision. Returns true only for the first call with this order + key, so callers notify exactly once. */
create or replace function public._order_sla_log(p_order_id uuid, p_order_number text, p_key text, p_rule text, p_stage text, p_decision text, p_facts jsonb, p_actor text default 'system')
returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into public.order_sla_events (order_id, order_number, event_key, rule, stage, decision, facts, actor, actor_id)
  values (p_order_id, p_order_number, p_key, p_rule, p_stage, p_decision, coalesce(p_facts, '{}'::jsonb), p_actor, auth.uid())
  on conflict (order_id, event_key) do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke all on function public._order_sla_log(uuid, text, text, text, text, text, jsonb, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. The evaluation: stage, clock, due time and lateness of every open order
-- ---------------------------------------------------------------------------
/**
 * One row per open order (or the one asked for). Stage and action come from the order's real state:
 *   payment     placed, not cash, not paid.   await_payment (customer; from placement; payment_pending_minutes)
 *                                             confirm_payment (shop; from the customer's "I have paid"; payment check target)
 *   acceptance  placed and payable, or confirmed but unaccepted while acceptance is required.  accept (shop)
 *   packing     confirmed / preparing.        pack (shop), or customer_reply while an unavailable item waits for the customer
 *   rider       packed, nobody has accepted.  find_rider (shop)
 *   delivery    a rider holds it.             chase_pickup (not collected yet) / chase_delivery (on the road)
 * A scheduled order's clock starts at its slot, never earlier (`on_hold` until then; the payment window is
 * the exception: it always runs from placement). A target of 0 means the stage is not timed.
 * `late_since` is the earliest deadline already crossed: the stage's due time or the promised time.
 */
create or replace function public._order_sla_eval(p_order_id uuid default null)
returns table (
  order_id uuid, order_number text, status public.order_status, channel text,
  payment_method public.payment_method, payment_status public.payment_status, total numeric,
  stage text, action text, waiting_on text,
  clock_start timestamptz, target_minutes int, due_at timestamptz, stage_late_minutes int,
  on_hold boolean, promised_at timestamptz, promise_late_minutes int,
  is_late boolean, overdue_since timestamptz, overdue_minutes int,
  age_minutes int, is_stale boolean,
  paid boolean, upi_waiting boolean, upi_claimed_at timestamptz, accepted_at timestamptz,
  exception text, assignment_id uuid, rider_user_id uuid, created_at timestamptz
) language sql stable security definer set search_path = public as $$
  with cfg as (
    select public.get_setting_bool('order_sla_enabled', true) as enabled,
           public.get_setting_bool('order_alert_require_accept', true) as require_accept,
           greatest(5, public.get_setting_num('payment_pending_minutes', 30))::int as m_payment,
           greatest(0, public.get_setting_num('order_sla_payment_check_minutes', 10))::int as m_check,
           greatest(0, public.get_setting_num('order_sla_accept_minutes', 5))::int as m_accept,
           greatest(0, public.get_setting_num('order_sla_packing_minutes', 15))::int as m_pack,
           greatest(0, public.get_setting_num('order_sla_rider_wait_minutes', 10))::int as m_rider,
           greatest(0, public.get_setting_num('order_sla_delivery_minutes', 25))::int as m_delivery,
           greatest(0, public.get_setting_num('order_sla_stale_minutes', 180))::int as m_stale
  ), base as (
    select o.id, o.order_number as onum, o.status as st, coalesce(o.channel, 'retail') as chan,
           o.payment_method as pm, o.payment_status as ps, o.total as tot, o.created_at as placed, o.confirmed_at as confirmed,
           o.accepted_at as accepted, o.ready_at as ready, o.promised_at as promised, o.exception as exc,
           (o.delivery_type = 'scheduled' and o.scheduled_slot_start is not null) as scheduled, o.scheduled_slot_start as slot_start,
           (pu.id is not null) as upi_wait, pu.claimed_at as upi_claimed,
           la.id as a_id, la.responded_at as a_accepted, dp.user_id as rider_uid,
           exists (select 1 from public.order_exceptions x where x.order_id = o.id and x.status = 'pending') as item_pending
    from public.orders o
    left join lateral (
      select p.id, nullif(p.raw_response ->> 'claimed_at', '')::timestamptz as claimed_at
      from public.payments p
      where p.order_id = o.id and o.payment_status = 'pending' and p.provider::text = 'upi' and p.status = 'pending'
      order by p.created_at desc limit 1) pu on true
    left join lateral (
      select a.id, a.responded_at, a.rider_id from public.delivery_assignments a
      where a.order_id = o.id and a.status in ('accepted', 'picked_up') order by a.created_at desc limit 1) la on true
    left join public.delivery_partners dp on dp.id = la.rider_id
    where o.status in ('placed', 'confirmed', 'preparing', 'ready_for_pickup', 'rider_assigned', 'out_for_delivery')
      and (p_order_id is null or o.id = p_order_id)
  ), staged as (
    select b.*, c.*,
      case when b.st = 'placed' and b.pm <> 'cod' and b.ps not in ('paid', 'authorized') then 'payment'
           when b.st = 'placed' then 'acceptance'
           when b.st in ('confirmed', 'preparing') and b.accepted is null and c.require_accept then 'acceptance'
           when b.st in ('confirmed', 'preparing') then 'packing'
           when b.st = 'ready_for_pickup' then 'rider'
           else 'delivery' end as stg
    from base b cross join cfg c
  ), acted as (
    select s.*,
      case s.stg
        when 'payment' then case when s.upi_claimed is not null then 'confirm_payment' else 'await_payment' end
        when 'acceptance' then 'accept'
        when 'packing' then case when s.item_pending then 'customer_reply' else 'pack' end
        when 'rider' then 'find_rider'
        else case when s.st = 'rider_assigned' then 'chase_pickup' else 'chase_delivery' end end as act
    from staged s
  ), timed as (
    select a.*,
      case a.act
        when 'await_payment' then a.placed
        when 'confirm_payment' then a.upi_claimed
        when 'accept' then case when a.st = 'placed' then a.placed else coalesce(a.confirmed, a.placed) end
        when 'find_rider' then coalesce(a.ready, a.confirmed, a.placed)
        when 'chase_pickup' then coalesce(a.a_accepted, a.ready, a.placed)
        when 'chase_delivery' then coalesce(a.a_accepted, a.ready, a.placed)
        else case when a.require_accept and a.accepted is not null then greatest(coalesce(a.confirmed, a.placed), a.accepted) else coalesce(a.confirmed, a.placed) end
      end as raw_start,
      case a.act
        when 'await_payment' then a.m_payment
        when 'confirm_payment' then a.m_check
        when 'accept' then a.m_accept
        when 'find_rider' then a.m_rider
        when 'chase_pickup' then a.m_delivery
        when 'chase_delivery' then a.m_delivery
        else a.m_pack end as target
    from acted a
  ), clocked as (
    select t.*,
      case when t.scheduled and t.stg <> 'payment' then greatest(t.raw_start, t.slot_start) else t.raw_start end as start_at,
      (t.scheduled and t.stg <> 'payment' and now() < t.slot_start) as hold,
      case when t.scheduled then greatest(t.placed, t.slot_start) else t.placed end as origin
    from timed t
  ), due as (
    select c.*,
      case when c.target > 0 then c.start_at + make_interval(mins => c.target) end as due,
      (c.enabled and not c.hold and c.promised is not null and c.promised < now()) as promise_late
    from clocked c
  ), judged as (
    select d.*, (d.enabled and not d.hold and d.due is not null and d.due < now()) as stage_late
    from due d
  ), final as (
    select j.*,
      case when j.stage_late and j.promise_late then least(j.due, j.promised)
           when j.stage_late then j.due
           when j.promise_late then j.promised end as since
    from judged j
  )
  select f.id, f.onum, f.st, f.chan, f.pm, f.ps, f.tot,
    f.stg, f.act,
    case when f.act in ('await_payment', 'customer_reply') then 'customer' when f.act in ('chase_pickup', 'chase_delivery') then 'rider' else 'shop' end,
    f.start_at, f.target, f.due,
    case when f.stage_late then greatest(0, floor(extract(epoch from now() - f.due) / 60))::int else 0 end,
    f.hold, f.promised,
    case when f.promise_late then greatest(0, floor(extract(epoch from now() - f.promised) / 60))::int else 0 end,
    (f.stage_late or f.promise_late), f.since,
    case when f.since is not null then greatest(0, floor(extract(epoch from now() - f.since) / 60))::int else 0 end,
    greatest(0, floor(extract(epoch from now() - f.origin) / 60))::int,
    (f.enabled and f.m_stale > 0 and not f.hold and f.origin <= now() - make_interval(mins => f.m_stale)),
    f.ps in ('paid', 'authorized'), f.upi_wait, f.upi_claimed, f.accepted,
    f.exc, f.a_id, f.rider_uid, f.placed
  from final f;
$$;
revoke all on function public._order_sla_eval(uuid) from public, anon, authenticated;

/** Why an order that is late for too long cannot simply be cancelled by the system. Internal. */
create or replace function public._order_sla_review_reason(p_status public.order_status, p_channel text, p_stage text, p_action text, p_paid boolean)
returns text language sql immutable as $$
  select case
    when p_channel = 'wholesale' then 'wholesale'
    when p_status in ('rider_assigned', 'out_for_delivery') then 'with_rider'
    when p_status = 'ready_for_pickup' then 'packed'
    when p_paid then 'paid'
    when p_action = 'confirm_payment' then 'payment_claimed'
    when p_stage = 'payment' then 'unpaid'
    when p_status in ('confirmed', 'preparing') then 'confirmed'
    else 'not_accepted' end;
$$;
revoke all on function public._order_sla_review_reason(public.order_status, text, text, text, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. The sweep
-- ---------------------------------------------------------------------------
/** "12 min", "2 hr 5 min", "3 d": the same wording the admin screens use. */
create or replace function public._minutes_words(p_minutes int)
returns text language sql immutable as $$
  select case when p_minutes < 60 then p_minutes || ' min'
              when p_minutes < 1440 then (p_minutes / 60) || ' hr' || case when p_minutes % 60 > 0 then ' ' || (p_minutes % 60) || ' min' else '' end
              else (p_minutes / 1440) || ' d' end;
$$;

create or replace function public.order_sla_sweep()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_enabled boolean := public.get_setting_bool('order_sla_enabled', true);
  v_alert_admins boolean := public.get_setting_bool('order_sla_alert_admins', true);
  v_alert_rider boolean := public.get_setting_bool('order_sla_alert_rider', true);
  v_delay_min int := greatest(0, public.get_setting_num('order_sla_customer_delay_minutes', 10))::int;
  v_remind_min int := greatest(0, public.get_setting_num('order_sla_payment_reminder_minutes', 10))::int;
  v_review_min int := greatest(0, public.get_setting_num('order_sla_review_minutes', 60))::int;
  v_stale_min int := greatest(0, public.get_setting_num('order_sla_stale_minutes', 180))::int;
  v_cancel_unpaid boolean := public.get_setting_bool('order_auto_cancel_unpaid', true);
  v_cancel_unaccepted boolean := public.get_setting_bool('order_auto_cancel_unaccepted', false);
  v_unaccepted_min int := greatest(0, public.get_setting_num('order_auto_cancel_unaccepted_minutes', 120))::int;
  v_pay_window int := greatest(5, public.get_setting_num('payment_pending_minutes', 30))::int;
  v_require boolean := public.get_setting_bool('order_alert_require_accept', true);
  v_escalate int := public.get_setting_num('order_alert_escalate_minutes', 10)::int;
  v_recover int := greatest(1, public.get_setting_num('order_alert_recover_minutes', 180))::int;
  v_cod boolean := public.get_setting_bool('cod_enabled', true);
  r record; v_facts jsonb; v_key text; v_stamp text; v_reason text; v_title text; v_body text; v_told boolean;
  v_covered boolean; v_eligible boolean; v_waited int; v_err text; v_link jsonb; v_facts2 jsonb;
  v_review_due boolean; v_new_review boolean; v_new_stale boolean;
  n_checked int := 0; n_late int := 0; n_alerts int := 0; n_rider int := 0; n_customer int := 0; n_reminders int := 0;
  n_review int := 0; n_cancelled int := 0; n_failed int := 0; v_result jsonb;
begin
  if not public.is_admin_or_service() then raise exception 'FORBIDDEN'; end if;

  if not v_enabled then
    update public.orders set late_stage = null, late_since = null where late_since is not null or late_stage is not null;
    v_result := jsonb_build_object('enabled', false, 'ran_at', now());
    update public.order_sla_state set last_run_at = now(), last_result = v_result where id;
    return v_result;
  end if;

  for r in select * from public._order_sla_eval() e order by e.created_at loop
    n_checked := n_checked + 1;
    v_told := false;
    v_stamp := coalesce(to_char(r.clock_start at time zone 'UTC', 'YYYYMMDDHH24MISS'), 'na');
    v_link := jsonb_build_object('order_id', r.order_id, 'order_number', r.order_number, 'url', '/admin/orders/' || r.order_id);
    v_facts := jsonb_build_object('status', r.status, 'stage', r.stage, 'action', r.action, 'waiting_on', r.waiting_on,
      'clock_start', r.clock_start, 'target_minutes', r.target_minutes, 'due_at', r.due_at, 'stage_late_minutes', r.stage_late_minutes,
      'promised_at', r.promised_at, 'promise_late_minutes', r.promise_late_minutes, 'age_minutes', r.age_minutes,
      'payment_method', r.payment_method, 'payment_status', r.payment_status, 'paid', r.paid, 'upi_claimed', r.upi_claimed_at is not null,
      'accepted', r.accepted_at is not null, 'has_rider', r.assignment_id is not null, 'channel', r.channel, 'exception', r.exception,
      'run_by', auth.uid());

    -- (a) The marker Realtime carries to the admin list. Written only when it changes.
    update public.orders set late_stage = case when r.is_late then r.stage end, late_since = case when r.is_late then r.overdue_since end
    where id = r.order_id and (late_stage is distinct from case when r.is_late then r.stage end or late_since is distinct from case when r.is_late then r.overdue_since end);
    if r.is_late then n_late := n_late + 1; end if;

    -- (b) The customer still has to pay: one reminder, well before the window closes.
    if r.action = 'await_payment' and v_remind_min > 0 and v_remind_min < v_pay_window and r.age_minutes >= v_remind_min and r.stage_late_minutes = 0 then
      if public._order_sla_log(r.order_id, r.order_number, 'payment_reminder', 'payment_reminder', r.stage, 'notified_customer', v_facts) then
        perform public.notify_user((select user_id from public.orders where id = r.order_id), 'payment_reminder', 'Your order is waiting for payment',
          format('Order %s (₹%s) has not been paid yet.', r.order_number, to_char(r.total, 'FM9999990.00'))
            || case when r.upi_waiting then ' Pay by UPI from the order page and tell us once you have paid' || case when v_cod then ', or switch it to cash on delivery.' else '.' end
                    else ' Open the order to complete the payment.' end
            || case when v_cancel_unpaid then format(' Unpaid orders are cancelled %s minutes after they are placed.', v_pay_window) else '' end,
          jsonb_build_object('order_id', r.order_id, 'order_number', r.order_number));
        n_reminders := n_reminders + 1;
      end if;
    end if;

    -- (c) A cash order nobody ever confirmed: the one new automatic cancellation, only when switched on.
    v_eligible := r.status = 'placed' and r.stage = 'acceptance' and r.payment_method = 'cod' and r.payment_status = 'cod_pending'
      and r.accepted_at is null and r.channel <> 'wholesale' and not r.on_hold and r.assignment_id is null
      and coalesce(r.exception, '') <> 'item_exception'
      and not exists (select 1 from public.delivery_assignments a where a.order_id = r.order_id and a.status in ('offered', 'accepted', 'picked_up'))
      and not exists (select 1 from public.orders o where o.id = r.order_id and o.packed_at is not null);
    v_waited := greatest(0, floor(extract(epoch from now() - r.clock_start) / 60))::int;
    if v_cancel_unaccepted and v_unaccepted_min > 0 and v_eligible and v_waited >= v_unaccepted_min
       and not exists (select 1 from public.order_sla_events x where x.order_id = r.order_id and x.event_key = 'auto_cancel_failed:unaccepted') then
      begin
        perform public.cancel_order(r.order_id, 'We could not confirm this order in time, so it was cancelled automatically. Nothing was charged.');
        perform public._order_sla_log(r.order_id, r.order_number, 'auto_cancel:unaccepted', 'auto_cancel', r.stage, 'cancelled',
          v_facts || jsonb_build_object('rule', 'order_auto_cancel_unaccepted', 'waited_minutes', v_waited, 'limit_minutes', v_unaccepted_min, 'refund', 'none: cash on delivery, nothing was collected'));
        -- cancel_order tells the admins itself unless an admin's session ran the sweep.
        if public.is_admin() then
          perform public.notify_admins('order_cancelled', 'Order ' || r.order_number || ' cancelled', format('Cancelled automatically: not confirmed within %s minutes.', v_unaccepted_min), v_link);
        end if;
        n_cancelled := n_cancelled + 1;
        continue;
      exception when others then
        v_err := sqlerrm;
        perform public._order_sla_log(r.order_id, r.order_number, 'auto_cancel_failed:unaccepted', 'auto_cancel', r.stage, 'failed',
          v_facts || jsonb_build_object('rule', 'order_auto_cancel_unaccepted', 'error', v_err));
        n_failed := n_failed + 1;
      end;
    end if;

    if not r.is_late and not r.is_stale then continue; end if;

    -- (d) Late for too long, or simply old: a person has to decide. Never a cancellation.
    --     An order the rule above will cancel at its own time is left to that rule.
    v_review_due := v_review_min > 0 and r.is_late and r.overdue_minutes >= v_review_min;
    if not (v_cancel_unaccepted and v_unaccepted_min > 0 and v_eligible) and (v_review_due or r.is_stale) then
      v_reason := public._order_sla_review_reason(r.status, r.channel, r.stage, r.action, r.paid);
      v_facts2 := v_facts || jsonb_build_object('reason', v_reason, 'overdue_minutes', r.overdue_minutes, 'review_after_minutes', v_review_min,
        'stale_after_minutes', v_stale_min, 'auto_cancel', 'not allowed for this order: ' || v_reason);
      v_new_review := false; v_new_stale := false;
      if v_review_due then v_new_review := public._order_sla_log(r.order_id, r.order_number, 'review:' || r.stage || ':' || v_stamp, 'review', r.stage, 'flagged_review', v_facts2); end if;
      if r.is_stale then v_new_stale := public._order_sla_log(r.order_id, r.order_number, 'stale', 'stale', r.stage, 'flagged_review', v_facts2); end if;
      if v_new_review or v_new_stale then
        update public.orders set review_reason = v_reason, review_at = coalesce(review_at, now()) where id = r.order_id;
        n_review := n_review + 1;
        if v_alert_admins then
          v_body := case v_reason
            when 'wholesale' then 'A wholesale order is never cancelled automatically. Deliver it or agree a new time with the buyer.'
            when 'with_rider' then 'It is with a rider, so it is never cancelled automatically. Call the rider, then the customer.'
            when 'packed' then 'It is packed and no rider has taken it. Assign a rider, or cancel it yourself so the stock goes back.'
            when 'paid' then format('₹%s is already paid, so it is never cancelled automatically. Complete it, or cancel it yourself so the refund is recorded.', to_char(r.total, 'FM9999990.00'))
            when 'payment_claimed' then 'The customer says they paid by UPI and nobody has checked. It is never cancelled automatically. Check the bank under Payments.'
            when 'unpaid' then 'It is unpaid and automatic cancellation of unpaid orders is off. Call the customer or cancel it.'
            when 'confirmed' then 'The customer was told it is confirmed, so it is never cancelled automatically. Pack it, or cancel it yourself.'
            else 'Nobody has confirmed it. Accept it, or cancel it yourself.' end;
          perform public.notify_admins('order_review', format('Order %s needs a decision', r.order_number),
            case when r.is_late then format('%s late (%s). ', public._minutes_words(r.overdue_minutes), r.stage) else format('Open for %s. ', public._minutes_words(r.age_minutes)) end || v_body,
            v_link || jsonb_build_object('reason', v_reason));
          n_alerts := n_alerts + 1; v_told := true;
        end if;
      end if;
    end if;

    -- (e) Past a stage target: tell the people who can act, once for this order + stage + crossing.
    if r.is_late and r.due_at is not null and r.due_at < now() then
      v_key := 'late:' || r.stage || ':' || v_stamp;
      -- The acceptance escalation that already exists (order_unattended, 0035/0046) covers these; do not say it twice.
      v_covered := v_escalate > 0 and r.accepted_at is null and r.status in ('placed', 'confirmed', 'preparing') and r.age_minutes < v_recover
        and ((r.stage = 'acceptance' and v_require) or r.upi_waiting);
      -- An unpaid order inside the automatic rule is about to be cancelled by it: nothing to chase.
      if r.action = 'await_payment' and v_cancel_unpaid then v_covered := true; end if;
      if public._order_sla_log(r.order_id, r.order_number, v_key, 'late', r.stage,
           case when not v_alert_admins then 'recorded' when v_told then 'recorded_with_review_alert' when v_covered then 'recorded_covered_by_existing_alert' else 'notified_admins' end, v_facts) then
        if v_alert_admins and not v_told and not v_covered then
          v_title := case r.action
            when 'confirm_payment' then format('Check the UPI payment for %s', r.order_number)
            when 'await_payment' then format('Order %s is still unpaid', r.order_number)
            when 'accept' then format('Order %s is waiting to be accepted', r.order_number)
            when 'customer_reply' then format('Order %s is waiting for the customer', r.order_number)
            when 'pack' then format('Order %s is late in packing', r.order_number)
            when 'find_rider' then format('Order %s is packed with no rider', r.order_number)
            when 'chase_pickup' then format('The rider has not collected %s', r.order_number)
            else format('Order %s is late on the road', r.order_number) end;
          v_body := case r.action
            when 'confirm_payment' then format('The customer said they paid ₹%s %s ago (target %s min). Find it in the bank and mark it received under Payments.', to_char(r.total, 'FM9999990.00'), public._minutes_words(r.stage_late_minutes + r.target_minutes), r.target_minutes)
            when 'await_payment' then format('No payment %s after it was placed. Call the customer, or cancel it to free the stock.', public._minutes_words(r.age_minutes))
            when 'accept' then format('Waiting %s (target %s min). Accept it, or mark it as can''t fulfil.', public._minutes_words(r.stage_late_minutes + r.target_minutes), r.target_minutes)
            when 'customer_reply' then format('An unavailable item is waiting for the customer''s answer and packing is %s over. Call the customer or resolve it for them.', public._minutes_words(r.stage_late_minutes))
            when 'pack' then format('In packing for %s (target %s min). Pack it and tap Packed.', public._minutes_words(r.stage_late_minutes + r.target_minutes), r.target_minutes)
            when 'find_rider' then format('Packed %s ago (target %s min) and no rider has accepted. Assign a rider or call one.', public._minutes_words(r.stage_late_minutes + r.target_minutes), r.target_minutes)
            when 'chase_pickup' then format('Accepted %s ago (target %s min to deliver) and the bag is still at the shop. Call the rider or unassign them.', public._minutes_words(r.stage_late_minutes + r.target_minutes), r.target_minutes)
            else format('With the rider for %s (target %s min). Call the rider.', public._minutes_words(r.stage_late_minutes + r.target_minutes), r.target_minutes) end;
          perform public.notify_admins('order_late', v_title, v_body, v_link || jsonb_build_object('stage', r.stage, 'action', r.action));
          n_alerts := n_alerts + 1;
        end if;
        -- The rider who holds it hears once as well.
        if v_alert_rider and r.stage = 'delivery' and r.rider_user_id is not null then
          perform public.notify_user(r.rider_user_id, 'delivery_late', format('Order %s is running late', r.order_number),
            case when r.action = 'chase_pickup' then 'It is packed and waiting for you at the pickup point. Please collect it now, or tell the shop if you cannot.'
                 else 'Please deliver it now, or call the shop if something is stopping you.' end,
            jsonb_build_object('order_id', r.order_id, 'order_number', r.order_number, 'assignment_id', r.assignment_id, 'url', '/rider'));
          n_rider := n_rider + 1;
        end if;
      end if;
    end if;

    -- (f) Past the promised time by the grace: the customer is told once, with no new time invented.
    if v_delay_min > 0 and r.promise_late_minutes >= v_delay_min and r.action <> 'await_payment' then
      if public._order_sla_log(r.order_id, r.order_number, 'customer_delay', 'customer_delay', r.stage,
           case when r.is_stale then 'recorded_too_old_to_message' else 'notified_customer' end, v_facts || jsonb_build_object('grace_minutes', v_delay_min)) then
        update public.orders set delayed_at = coalesce(delayed_at, now()) where id = r.order_id;
        if not r.is_stale then
          perform public.notify_user((select user_id from public.orders where id = r.order_id), 'order_delayed', 'Your order is running late',
            format('Order %s is taking longer than the time we promised. We are sorry for the wait. You can follow it on the order page, or call us if you need it sooner.', r.order_number),
            jsonb_build_object('order_id', r.order_id, 'order_number', r.order_number));
          n_customer := n_customer + 1;
        end if;
      end if;
    end if;
  end loop;

  v_result := jsonb_build_object('enabled', true, 'checked', n_checked, 'late', n_late, 'admin_alerts', n_alerts, 'rider_alerts', n_rider,
    'customer_delay_notices', n_customer, 'payment_reminders', n_reminders, 'flagged_review', n_review,
    'auto_cancelled', n_cancelled, 'auto_cancel_failed', n_failed, 'ran_at', now());
  update public.order_sla_state set last_run_at = now(), last_result = v_result where id;
  return v_result;
end $$;
revoke all on function public.order_sla_sweep() from public, anon;
grant execute on function public.order_sla_sweep() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. The rule that already existed: unpaid online orders. Same cancellation, now switchable and audited.
-- ---------------------------------------------------------------------------
/** 0042 body + the `order_auto_cancel_unpaid` switch + one audit row per cancellation. A UPI order the customer says they paid is still never touched. */
create or replace function public.expire_unpaid_orders(p_minutes int default 30)
returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if auth.role() <> 'service_role' and not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if not public.get_setting_bool('order_auto_cancel_unpaid', true) then return 0; end if;
  for r in select o.id, o.order_number, o.payment_method, o.total, o.created_at from public.orders o
    where o.status = 'placed' and o.payment_status = 'pending' and o.payment_method <> 'cod' and o.created_at < now() - make_interval(mins => p_minutes)
      and not exists (select 1 from public.payments p where p.order_id = o.id and p.provider::text = 'upi' and p.status = 'pending' and p.raw_response ? 'claimed_at')
  loop
    perform public.cancel_order(r.id, 'Payment not completed');
    perform public._order_sla_log(r.id, r.order_number, 'auto_cancel:unpaid', 'auto_cancel', 'payment', 'cancelled',
      jsonb_build_object('rule', 'order_auto_cancel_unpaid', 'limit_minutes', p_minutes, 'payment_method', r.payment_method, 'payment_status', 'pending',
        'waited_minutes', floor(extract(epoch from now() - r.created_at) / 60)::int, 'refund', 'none: no payment was received', 'run_by', auth.uid()));
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Housekeeping: the sweep joins the bundle the scheduler already calls every minute
-- ---------------------------------------------------------------------------
/**
 * 0050 body + order_sla_sweep(). The sweep runs last and inside its own block: if it ever fails, the
 * dispatch work above is kept and the error is stored where the admin screen shows it.
 */
create or replace function public.run_order_housekeeping()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_offers int; v_riders int; v_dispatched int; v_exceptions int; v_escalated int; v_unpaid int; v_sla jsonb; v_err text;
begin
  if not public.is_admin_or_service() then raise exception 'FORBIDDEN'; end if;
  v_offers := public._expire_stale_offers();
  v_riders := public._sleep_stale_riders();
  v_dispatched := public.dispatch_pending();
  v_exceptions := public.expire_item_exceptions();
  v_escalated := public.escalate_unattended_orders();
  v_unpaid := public.expire_unpaid_orders(greatest(5, public.get_setting_num('payment_pending_minutes', 30))::int);
  begin
    v_sla := public.order_sla_sweep();
  exception when others then
    v_err := sqlerrm;
    v_sla := jsonb_build_object('error', v_err);
    update public.order_sla_state set last_error = v_err, last_error_at = now() where id;
  end;
  return jsonb_build_object('expired_offers', v_offers, 'riders_set_offline', v_riders, 'orders_offered', v_dispatched,
    'exceptions_expired', v_exceptions, 'orders_escalated', v_escalated, 'unpaid_cancelled', v_unpaid, 'order_timing', v_sla, 'ran_at', now());
end $$;
revoke all on function public.run_order_housekeeping() from public, anon;
grant execute on function public.run_order_housekeeping() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8. What the admin screens read
-- ---------------------------------------------------------------------------
/**
 * Every open order with its stage, due time and lateness, worked out now (not from the markers), plus
 * the counts, the targets, the cancellation policy as it is set, and when the sweep last ran.
 * `p_ids` narrows the rows to one page of a list; the counts always cover every open order.
 */
create or replace function public.admin_order_sla(p_ids uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_state public.order_sla_state; v_rows jsonb; v_counts jsonb;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into v_state from public.order_sla_state where id;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', e.order_id, 'order_number', e.order_number, 'status', e.status, 'channel', e.channel,
      'stage', e.stage, 'action', e.action, 'waiting_on', e.waiting_on,
      'clock_start', e.clock_start, 'target_minutes', e.target_minutes, 'due_at', e.due_at, 'stage_late_minutes', e.stage_late_minutes,
      'on_hold', e.on_hold, 'promised_at', e.promised_at, 'promise_late_minutes', e.promise_late_minutes,
      'is_late', e.is_late, 'late_since', e.overdue_since, 'late_minutes', e.overdue_minutes,
      'age_minutes', e.age_minutes, 'is_stale', e.is_stale, 'paid', e.paid, 'upi_waiting', e.upi_waiting, 'upi_claimed_at', e.upi_claimed_at,
      'has_rider', e.assignment_id is not null, 'review_reason', o.review_reason, 'review_at', o.review_at, 'delayed_at', o.delayed_at
    ) order by e.is_late desc, e.overdue_since nulls last, e.created_at), '[]'::jsonb),
    jsonb_build_object(
      'open', count(*),
      'late', count(*) filter (where e.is_late),
      'review', count(*) filter (where o.review_at is not null),
      'stale', count(*) filter (where e.is_stale),
      'on_hold', count(*) filter (where e.on_hold),
      'by_stage', jsonb_build_object(
        'payment', count(*) filter (where e.is_late and e.stage = 'payment'),
        'acceptance', count(*) filter (where e.is_late and e.stage = 'acceptance'),
        'packing', count(*) filter (where e.is_late and e.stage = 'packing'),
        'rider', count(*) filter (where e.is_late and e.stage = 'rider'),
        'delivery', count(*) filter (where e.is_late and e.stage = 'delivery')))
  into v_rows, v_counts
  from public._order_sla_eval() e join public.orders o on o.id = e.order_id;
  if p_ids is not null then
    select coalesce(jsonb_agg(x), '[]'::jsonb) into v_rows from jsonb_array_elements(v_rows) x where (x ->> 'id')::uuid = any (p_ids);
  end if;
  return jsonb_build_object(
    'now', now(),
    'enabled', public.get_setting_bool('order_sla_enabled', true),
    'last_run_at', v_state.last_run_at, 'last_result', v_state.last_result, 'last_error', v_state.last_error, 'last_error_at', v_state.last_error_at,
    'targets', jsonb_build_object(
      'payment_window', greatest(5, public.get_setting_num('payment_pending_minutes', 30))::int,
      'payment_check', greatest(0, public.get_setting_num('order_sla_payment_check_minutes', 10))::int,
      'accept', greatest(0, public.get_setting_num('order_sla_accept_minutes', 5))::int,
      'packing', greatest(0, public.get_setting_num('order_sla_packing_minutes', 15))::int,
      'rider_wait', greatest(0, public.get_setting_num('order_sla_rider_wait_minutes', 10))::int,
      'delivery', greatest(0, public.get_setting_num('order_sla_delivery_minutes', 25))::int,
      'review_after', greatest(0, public.get_setting_num('order_sla_review_minutes', 60))::int,
      'stale_after', greatest(0, public.get_setting_num('order_sla_stale_minutes', 180))::int,
      'customer_delay', greatest(0, public.get_setting_num('order_sla_customer_delay_minutes', 10))::int),
    'policy', jsonb_build_object(
      'cancel_unpaid', public.get_setting_bool('order_auto_cancel_unpaid', true),
      'cancel_unaccepted', public.get_setting_bool('order_auto_cancel_unaccepted', false),
      'cancel_unaccepted_minutes', greatest(0, public.get_setting_num('order_auto_cancel_unaccepted_minutes', 120))::int,
      'auto_accept_orders', public.get_setting_bool('auto_accept_orders', true)),
    'counts', v_counts,
    'orders', v_rows);
end $$;
revoke all on function public.admin_order_sla(uuid[]) from public, anon;
grant execute on function public.admin_order_sla(uuid[]) to authenticated;

/**
 * An admin has looked at a flagged order and decided to keep it open. The flag is cleared and the
 * decision recorded with their note; the order is flagged again only if it crosses a new deadline.
 */
create or replace function public.admin_resolve_order_review(p_order_id uuid, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.orders; v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select * into o from public.orders where id = p_order_id for update;
  if o.id is null then raise exception 'ORDER_NOT_FOUND'; end if;
  if o.review_at is null then return jsonb_build_object('ok', true, 'already', true); end if;
  if v_note is not null and char_length(v_note) > 300 then v_note := left(v_note, 300); end if;
  update public.orders set review_reason = null, review_at = null where id = o.id;
  perform public._order_sla_log(o.id, o.order_number, 'review_cleared:' || to_char(clock_timestamp() at time zone 'UTC', 'YYYYMMDDHH24MISSUS'), 'review_cleared', o.late_stage, 'kept_open',
    jsonb_build_object('reason', o.review_reason, 'flagged_at', o.review_at, 'status', o.status, 'note', v_note, 'by', public._actor_name()), 'admin');
  return jsonb_build_object('ok', true, 'already', false);
end $$;
revoke all on function public.admin_resolve_order_review(uuid, text) from public, anon;
grant execute on function public.admin_resolve_order_review(uuid, text) to authenticated;
