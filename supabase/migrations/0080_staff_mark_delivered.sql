-- 0080: staff can mark a packed order delivered when no rider holds it (24 Dec 2026, owner:
-- "also give delivered options").
--
-- A packed order sometimes reaches the customer outside the rider app: the owner carries it, the customer
-- collects it from the shop, or a rider whose attempt was reported as failed hands it over later. Until now
-- such an order could only be cancelled. admin_mark_delivered closes it as delivered:
--   * admins only, with a written reason of at least 10 characters, recorded in the audit log with the
--     admin's name and in the delivery trail (delivery_otp_events, support_completed);
--   * only a packed order (ready_for_pickup) that no rider has accepted or collected. A rider who accepted
--     must be unassigned first; an order a rider has collected is completed with the customer's OTP or with
--     admin_confirm_delivery, as before;
--   * cash on delivery: the admin must confirm the full amount is with the shop and say whether it came as
--     cash or UPI. The money is booked to the shop, never to a rider's cash to hand over;
--   * an online order must already be held as paid (PAYMENT_PENDING otherwise);
--   * stock leaves through _order_finalise_stock, open rider requests are closed, the delivery codes are
--     wiped, reward points are given as on any delivery. A repeat answers already.
-- Riders still complete a delivery only with verify_delivery_otp.
--
-- Pure ASCII. Safe to run twice. Needs 0079.

create or replace function public.admin_mark_delivered(p_order_id uuid, p_reason text, p_money_received boolean default false, p_paid_by text default 'cash')
returns jsonb language plpgsql security definer set search_path = public as $$
declare o public.orders; v_reason text := trim(coalesce(p_reason, '')); v_mode text := lower(trim(coalesce(p_paid_by, 'cash')));
  v_points int := 0; v_cod boolean; v_closed int := 0;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if length(v_reason) < 10 then raise exception 'DELIVERED_REASON_REQUIRED: Write how the order reached the customer (at least 10 characters).'; end if;
  if length(v_reason) > 500 then v_reason := left(v_reason, 500); end if;
  select * into o from public.orders where id = p_order_id for update;
  if o.id is null then raise exception 'ORDER_NOT_FOUND'; end if;
  if o.status in ('delivered', 'completed') then return jsonb_build_object('ok', true, 'already', true, 'status', o.status); end if;
  if exists (select 1 from public.delivery_assignments a where a.order_id = o.id and a.status = 'picked_up') then
    raise exception 'RIDER_HAS_ORDER: A rider has collected this order. Complete it with the customer''s OTP, or use Complete without OTP.';
  end if;
  if exists (select 1 from public.delivery_assignments a where a.order_id = o.id and a.status = 'accepted') then
    raise exception 'RIDER_ON_ORDER: A rider has accepted this order. Unassign the rider first.';
  end if;
  if o.status <> 'ready_for_pickup' then
    raise exception 'NOT_PACKED_YET: Only a packed order can be marked delivered (this one is %).', replace(o.status::text, '_', ' ');
  end if;
  if o.exception = 'item_exception' then raise exception 'EXCEPTION_PENDING'; end if;

  v_cod := o.payment_method = 'cod';
  if v_cod and coalesce(o.total, 0) > 0 then
    if not coalesce(p_money_received, false) then
      raise exception 'CASH_NOT_CONFIRMED: Confirm that the shop has received the full amount.';
    end if;
    if v_mode not in ('cash', 'upi') then raise exception 'INVALID_PAYMENT_MODE'; end if;
  elsif not v_cod and o.payment_status not in ('paid', 'authorized', 'partially_refunded') then
    raise exception 'PAYMENT_PENDING';
  end if;

  -- Nobody is on the way any more.
  update public.delivery_assignments set status = 'cancelled', responded_at = coalesce(responded_at, now())
  where order_id = o.id and status = 'offered';
  get diagnostics v_closed = row_count;
  update public.order_secrets
  set sms_code_hash = null, sms_code_salt = null, sms_expires_at = null, app_code_hash = null, app_code_salt = null, app_expires_at = null
  where order_id = o.id;

  perform public._set_order_status(o.id, 'delivered', 'Marked delivered by Merta Deal staff');
  perform public._order_finalise_stock(o.id);

  if v_cod then
    update public.payments set status = 'cod_collected', collected_by = auth.uid(), collected_at = now() where order_id = o.id;
    update public.orders set payment_status = 'cod_collected' where id = o.id;
    -- Booked to the shop: no rider and no assignment, so it never counts as a rider's cash to hand over.
    -- A UPI payment the admin saw arrive is confirmed in the same step.
    insert into public.cod_collections (order_id, assignment_id, rider_id, amount, confirmed_via, collected_by, collected_mode, upi_verified_at, upi_verified_by)
    values (o.id, null, null, o.total, 'staff', auth.uid(), v_mode,
            case when v_mode = 'upi' then now() end, case when v_mode = 'upi' then auth.uid() end)
    on conflict (order_id) do nothing;
  end if;

  v_points := floor(coalesce(o.subtotal, 0) / 100) * public.get_setting_num('reward_points_per_100', 1)::int;
  if v_points > 0 and not exists (select 1 from public.reward_transactions r where r.order_id = o.id and r.points > 0) then
    update public.profiles set reward_points = reward_points + v_points where id = o.user_id;
    insert into public.reward_transactions (user_id, points, reason, order_id) values (o.user_id, v_points, 'Order ' || o.order_number, o.id);
  else
    v_points := 0;
  end if;

  insert into public.audit_logs (actor_id, actor_role, action, entity, entity_id, before_data, after_data)
  values (auth.uid(), (select role from public.profiles where id = auth.uid()), 'delivery.marked_delivered_by_staff', 'order', o.id::text,
          jsonb_build_object('status', o.status, 'exception', o.exception, 'payment_status', o.payment_status),
          jsonb_build_object('status', 'delivered', 'reason', v_reason, 'money_received', v_cod and coalesce(p_money_received, false),
                             'paid_by', case when v_cod then v_mode end, 'amount', case when v_cod then o.total end, 'offers_closed', v_closed));
  perform public._delivery_otp_event(o.id, null, 'support_completed', 'admin',
    jsonb_build_object('reason', v_reason, 'kind', 'staff_no_rider', 'cash_collected', v_cod and coalesce(p_money_received, false),
                       'paid_by', case when v_cod then v_mode end, 'by', public._actor_name()));
  return jsonb_build_object('ok', true, 'status', 'delivered', 'points', v_points);
end $$;

revoke all on function public.admin_mark_delivered(uuid, text, boolean, text) from public, anon;
grant execute on function public.admin_mark_delivered(uuid, text, boolean, text) to authenticated;
