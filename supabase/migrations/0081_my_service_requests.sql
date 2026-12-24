-- ============================================================================
-- MERTA DEAL: a customer reads their own service requests (Account -> Service requests).
--
-- Until now a request (gift, sweets, cake, food, urgent delivery, bulk quotation, pickup and drop) could be
-- read by admins only, so the customer had no way to see what became of one after sending it.
--
--   my_service_requests(p_limit)  the caller's own requests, newest first: those sent while signed in to this
--                                 account (user_id), and those sent with the mobile number this account proved
--                                 by OTP (auth.users.phone + phone_confirmed_at; a number typed on a profile
--                                 proves nothing and is never matched). So a request sent before signing in
--                                 shows up once the customer signs in with that number.
--
-- It returns what the customer wrote, the status and the charge told to them. Never the staff's internal
-- note, who handled it, or the receiver's phone number. The table's own policy is unchanged (admins only).
-- Read-only; needs 0039 (the table) and 0060 (_mobile10). Idempotent.
-- ============================================================================
create index if not exists service_requests_user_idx on public.service_requests (user_id, created_at desc);

create or replace function public.my_service_requests(p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_mobile text;
begin
  if v_uid is null then raise exception 'FORBIDDEN'; end if;
  select public._mobile10(u.phone) into v_mobile from auth.users u where u.id = v_uid and u.phone_confirmed_at is not null;
  if v_mobile is null or v_mobile !~ '^[6-9][0-9]{9}$' then v_mobile := null; end if;
  return jsonb_build_object('requests', coalesce((
    select jsonb_agg(to_jsonb(x) order by x.created_at desc)
      from (
        select r.id, r.request_number, r.kind, r.status, r.item_type, r.quantity, r.occasion, r.pickup_location, r.drop_location,
               r.destination, r.place_name, r.place_detail, r.via_reception, r.recipient_name, r.gift_message,
               r.preferred_at, r.urgency, r.notes, r.quoted_charge, r.created_at, r.updated_at
          from public.service_requests r
         where r.user_id = v_uid or (v_mobile is not null and r.customer_phone = v_mobile)
         order by r.created_at desc
         limit greatest(1, least(coalesce(p_limit, 50), 100))
      ) x), '[]'::jsonb));
end $$;
revoke all on function public.my_service_requests(integer) from public, anon;
grant execute on function public.my_service_requests(integer) to authenticated;
