-- Rider standing (0060): an approved delivery partner is never asked to apply again.
--
-- What happened: a delivery partner's sign-in is the email + password account an admin creates. Since the
-- shop's login became "mobile number + OTP" (20 Nov 2026), the same person signing in at the shop with
-- their mobile gets a SECOND account (a customer one, made at the first OTP). One browser holds one
-- session for the shop, the admin and the rider app, so the rider app then ran as that customer account,
-- found no delivery_partners row for it and showed "Apply as a delivery partner" to someone who was
-- approved and delivering. Nothing was lost: the partner record sits untouched on the first account.
--
-- This migration lets the rider app tell those cases apart, and stops the second account from filing a
-- second partner record. It changes no rows, grants no role and approves nothing:
--   my_rider_standing()  what is known about the caller as a delivery partner: their own record, a
--                        partner record on ANOTHER account with the mobile number this session proved
--                        by OTP, and an application left on the public form with that number.
--   delivery_partners    a self-registration is refused when either of the last two exists.
--
-- Only a mobile number confirmed by OTP (auth.users.phone + phone_confirmed_at) is matched. The number on
-- a profile is typed in by its owner and proves nothing, so it is never the caller's side of the match.
-- The function answers with statuses only: no name, number, email or id of the other account.

create or replace function public._mobile10(p text) returns text language sql immutable as
$$ select nullif(right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 10), '') $$;

create or replace function public.my_rider_standing()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_mobile text; v_own text; v_other text; v_app text;
begin
  if v_uid is null then return jsonb_build_object('signed_in', false, 'partner', null, 'other_account', null, 'application', null); end if;
  select dp.status::text into v_own from public.delivery_partners dp where dp.user_id = v_uid;
  select public._mobile10(u.phone) into v_mobile from auth.users u where u.id = v_uid and u.phone_confirmed_at is not null;
  if v_mobile ~ '^[6-9][0-9]{9}$' then
    -- Another account that is a delivery partner and carries this number: on its profile, or because an
    -- admin created it from the application this number left.
    select dp.status::text into v_other
      from public.delivery_partners dp join public.profiles p on p.id = dp.user_id
     where dp.user_id <> v_uid
       and (public._mobile10(p.phone) = v_mobile
            or exists (select 1 from public.rider_applications a where a.created_user_id = dp.user_id and a.phone = v_mobile))
     order by (dp.status = 'active') desc, dp.created_at
     limit 1;
    select a.status into v_app from public.rider_applications a where a.phone = v_mobile order by a.created_at desc limit 1;
  end if;
  return jsonb_build_object('signed_in', true, 'partner', v_own, 'other_account', v_other, 'application', v_app);
end $$;
revoke all on function public.my_rider_standing() from public, anon;
grant execute on function public.my_rider_standing() to authenticated;

/** Someone registering THEMSELVES as a partner; an admin creating one, and the sign-up trigger, pass straight through. */
create or replace function public._delivery_partners_one_per_person() returns trigger
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if auth.uid() is null or auth.uid() <> new.user_id or public.is_admin() then return new; end if;
  v := public.my_rider_standing();
  if v ->> 'other_account' is not null then raise exception 'RIDER_ACCOUNT_EXISTS'; end if;
  if v ->> 'application' = 'new' then raise exception 'RIDER_APPLICATION_PENDING'; end if;
  return new;
end $$;
drop trigger if exists delivery_partners_one_per_person_trg on public.delivery_partners;
create trigger delivery_partners_one_per_person_trg before insert on public.delivery_partners
  for each row execute function public._delivery_partners_one_per_person();
