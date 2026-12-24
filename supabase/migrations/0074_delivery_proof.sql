-- 0074: photo proof of delivery (24 Dec 2026, owner).
--
-- The rider photographs the delivered parcel before the customer's code completes the delivery. The photo
-- lives in a PRIVATE storage bucket; only admins, the order's customer and the rider on that delivery can
-- read it, and the app shows it through short-lived signed URLs. Whether a photo is required is the setting
-- delivery_photo_required (inserted OFF: switch it on only once the rider app that can take the photo is
-- live, or riders could not complete a delivery). The staff-controlled exception is admin_waive_delivery_proof
-- (reason required, audited); the existing support completion (admin_confirm_delivery) needs no photo.
--
-- The delivery code itself is unchanged (0059 / 0063): made and checked on the server, sent to the mobile on
-- the order's address, never returned to the rider. Nothing here stores or returns a code.
--
-- Pure ASCII. Safe to run twice.

-- 1. Settings -------------------------------------------------------------------------------------------
insert into public.settings (key, value, "group", label, description, is_public) values
  ('delivery_photo_required', 'false', 'delivery', 'Rider must photograph the delivered order',
   'When on, the rider cannot complete a delivery until a photo of the delivered parcel is saved. Staff can allow one delivery without a photo from the order page, with a reason.', false),
  ('delivery_photo_max_photos', '5', 'delivery', 'Photos a rider may take for one delivery',
   'How many times the photo can be taken again for one delivery. The latest one counts.', false)
on conflict (key) do nothing;

-- 2. The record ------------------------------------------------------------------------------------------
create table if not exists public.delivery_proofs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  assignment_id uuid not null references public.delivery_assignments(id) on delete restrict,
  rider_id uuid not null references public.delivery_partners(id) on delete restrict,
  kind text not null check (kind in ('photo', 'waiver')),
  storage_path text,
  mime_type text,
  size_bytes int,
  reason text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  superseded_at timestamptz,
  constraint delivery_proofs_shape check (
    (kind = 'photo' and storage_path is not null and reason is null)
    or (kind = 'waiver' and storage_path is null and length(trim(coalesce(reason, ''))) >= 10))
);
create unique index if not exists delivery_proofs_path_key on public.delivery_proofs (storage_path) where storage_path is not null;
create index if not exists delivery_proofs_order_idx on public.delivery_proofs (order_id);
create index if not exists delivery_proofs_current_idx on public.delivery_proofs (assignment_id) where superseded_at is null;
comment on table public.delivery_proofs is 'Photo proof of delivery (0074). created_at is the upload time. Rows are never deleted; a newer photo supersedes the older one.';

alter table public.delivery_proofs enable row level security;
drop policy if exists "read delivery proof" on public.delivery_proofs;
create policy "read delivery proof" on public.delivery_proofs for select to authenticated using (
  public.is_admin()
  or exists (select 1 from public.orders o where o.id = delivery_proofs.order_id and o.user_id = auth.uid())
  or exists (select 1 from public.delivery_partners dp where dp.id = delivery_proofs.rider_id and dp.user_id = auth.uid()));
-- No insert / update / delete policy: rows are written only by the functions below.
revoke all on public.delivery_proofs from anon;
revoke insert, update, delete, truncate on public.delivery_proofs from authenticated;
grant select on public.delivery_proofs to authenticated;

-- Nothing is deleted, and the only change ever made to a row is marking it superseded, once.
create or replace function public._delivery_proofs_immutable()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'PROOF_IMMUTABLE: Delivery proof is never deleted.'; end if;
  if old.superseded_at is not null or new.superseded_at is null
     or (to_jsonb(new) - 'superseded_at') is distinct from (to_jsonb(old) - 'superseded_at') then
    raise exception 'PROOF_IMMUTABLE: Delivery proof cannot be changed.';
  end if;
  return new;
end $$;
drop trigger if exists delivery_proofs_immutable_trg on public.delivery_proofs;
create trigger delivery_proofs_immutable_trg before update or delete on public.delivery_proofs
  for each row execute function public._delivery_proofs_immutable();

-- 3. Helpers ---------------------------------------------------------------------------------------------
-- A delivery has what it needs: a current photo, or a staff waiver.
create or replace function public._delivery_proof_ok(p_assignment_id uuid)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.delivery_proofs p where p.assignment_id = p_assignment_id and p.superseded_at is null);
$$;
revoke all on function public._delivery_proof_ok(uuid) from public, anon, authenticated;

create or replace function public._delivery_proof_state(p_assignment_id uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare a public.delivery_assignments; ph public.delivery_proofs; w public.delivery_proofs; v_used int;
  v_max int := greatest(1, public.get_setting_num('delivery_photo_max_photos', 5))::int;
begin
  select * into a from public.delivery_assignments where id = p_assignment_id;
  if a.id is null then return null; end if;
  select * into ph from public.delivery_proofs where assignment_id = a.id and kind = 'photo' and superseded_at is null order by created_at desc limit 1;
  select * into w from public.delivery_proofs where assignment_id = a.id and kind = 'waiver' and superseded_at is null order by created_at desc limit 1;
  select count(*) into v_used from public.delivery_proofs where assignment_id = a.id and kind = 'photo';
  return jsonb_build_object(
    'required', public.get_setting_bool('delivery_photo_required', false),
    'done', ph.id is not null or w.id is not null,
    'has_photo', ph.id is not null,
    'uploaded_at', ph.created_at,
    'waived', w.id is not null,
    'photos_used', v_used, 'photos_left', greatest(v_max - v_used, 0),
    'locked', a.status <> 'picked_up',
    'path_prefix', a.order_id::text || '/' || a.id::text || '/',
    'max_bytes', 5242880, 'mime_types', jsonb_build_array('image/jpeg', 'image/png', 'image/webp'));
end $$;
revoke all on function public._delivery_proof_state(uuid) from public, anon, authenticated;

-- Storage rule: a rider may put a file only in the folder of a delivery they hold right now
-- (<order id>/<assignment id>/<random name>.<jpg|jpeg|png|webp>).
create or replace function public._can_upload_delivery_proof(p_name text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from public.delivery_assignments a
    join public.delivery_partners dp on dp.id = a.rider_id
    join public.orders o on o.id = a.order_id
    where dp.user_id = auth.uid() and a.status = 'picked_up' and o.status = 'out_for_delivery'
      and p_name ~ ('^' || a.order_id::text || '/' || a.id::text || '/[A-Za-z0-9_-]{8,64}[.](jpg|jpeg|png|webp)$'));
$$;
-- Storage rule: who may read a file: admins, the order's customer, the rider of that delivery.
create or replace function public._can_read_delivery_proof(p_name text)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select public.is_admin() or exists (
    select 1 from public.delivery_assignments a
    join public.orders o on o.id = a.order_id
    join public.delivery_partners dp on dp.id = a.rider_id
    where p_name like a.order_id::text || '/' || a.id::text || '/%'
      and (o.user_id = auth.uid() or dp.user_id = auth.uid()));
$$;
revoke all on function public._can_upload_delivery_proof(text) from public, anon;
revoke all on function public._can_read_delivery_proof(text) from public, anon;
grant execute on function public._can_upload_delivery_proof(text) to authenticated;
grant execute on function public._can_read_delivery_proof(text) to authenticated;

-- 4. Rider: state and attach -----------------------------------------------------------------------------
create or replace function public.rider_delivery_proof_state(p_assignment_id uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare dp public.delivery_partners; a public.delivery_assignments;
begin
  select * into dp from public.delivery_partners where user_id = auth.uid();
  if dp.id is null then raise exception 'NOT_A_RIDER'; end if;
  select * into a from public.delivery_assignments where id = p_assignment_id;
  if a.id is null or a.rider_id <> dp.id then raise exception 'FORBIDDEN'; end if;
  return public._delivery_proof_state(a.id);
end $$;
revoke all on function public.rider_delivery_proof_state(uuid) from public, anon;
grant execute on function public.rider_delivery_proof_state(uuid) to authenticated;

-- Records a photo the rider has just uploaded. The file must really be in the private bucket, in this
-- delivery's own folder, put there by this rider, an image of an allowed type and size. Calling it twice for
-- the same file changes nothing. Refused once the delivery is complete.
create or replace function public.rider_attach_delivery_proof(p_assignment_id uuid, p_path text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare dp public.delivery_partners; a public.delivery_assignments; o public.orders; v_obj jsonb; v_meta jsonb;
  v_size bigint; v_mime text; v_owner text; v_used int; v_id uuid;
  v_max int := greatest(1, public.get_setting_num('delivery_photo_max_photos', 5))::int;
  v_path text := trim(coalesce(p_path, ''));
begin
  select * into dp from public.delivery_partners where user_id = auth.uid();
  if dp.id is null then raise exception 'NOT_A_RIDER'; end if;
  select * into a from public.delivery_assignments where id = p_assignment_id for update;
  if a.id is null or a.rider_id <> dp.id then raise exception 'FORBIDDEN'; end if;
  if exists (select 1 from public.delivery_proofs where assignment_id = a.id and storage_path = v_path) then
    return public._delivery_proof_state(a.id) || jsonb_build_object('ok', true, 'already', true);
  end if;
  if a.status = 'delivered' then raise exception 'PROOF_LOCKED: This delivery is complete. Its photo can no longer be changed.'; end if;
  if a.status <> 'picked_up' then raise exception 'INVALID_STATE: %', a.status; end if;
  select * into o from public.orders where id = a.order_id;
  if o.status <> 'out_for_delivery' then raise exception 'INVALID_STATE: %', o.status; end if;
  if v_path !~ ('^' || a.order_id::text || '/' || a.id::text || '/[A-Za-z0-9_-]{8,64}[.](jpg|jpeg|png|webp)$') then
    raise exception 'PROOF_PATH_INVALID: This photo does not belong to this delivery.';
  end if;
  select count(*) into v_used from public.delivery_proofs where assignment_id = a.id and kind = 'photo';
  if v_used >= v_max then raise exception 'PROOF_LIMIT: The photo for this delivery has been taken % times. Ask Merta Deal support.', v_used; end if;

  if to_regclass('storage.objects') is null then raise exception 'PROOF_STORAGE_UNAVAILABLE: Photo storage is not set up.'; end if;
  execute 'select to_jsonb(s) from storage.objects s where s.bucket_id = $1 and s.name = $2' into v_obj using 'delivery-proofs', v_path;
  if v_obj is null then raise exception 'PROOF_NOT_UPLOADED: The photo did not reach the server. Take it again.'; end if;
  v_owner := coalesce(v_obj ->> 'owner_id', v_obj ->> 'owner');
  if v_owner is not null and v_owner <> auth.uid()::text then raise exception 'FORBIDDEN'; end if;
  v_meta := coalesce(v_obj -> 'metadata', '{}'::jsonb);
  v_mime := lower(coalesce(v_meta ->> 'mimetype', ''));
  v_size := nullif(v_meta ->> 'size', '')::bigint;
  if v_mime not in ('image/jpeg', 'image/png', 'image/webp') then raise exception 'PROOF_TYPE: The photo must be a JPG, PNG or WebP picture.'; end if;
  if v_size is null or v_size <= 0 then raise exception 'PROOF_NOT_UPLOADED: The photo did not reach the server. Take it again.'; end if;
  if v_size > 5242880 then raise exception 'PROOF_TOO_LARGE: The photo is larger than 5 MB.'; end if;

  update public.delivery_proofs set superseded_at = now() where assignment_id = a.id and kind = 'photo' and superseded_at is null;
  insert into public.delivery_proofs (order_id, assignment_id, rider_id, kind, storage_path, mime_type, size_bytes, created_by)
  values (o.id, a.id, dp.id, 'photo', v_path, v_mime, v_size::int, auth.uid())
  returning id into v_id;
  perform public.audit('delivery.proof_attached', 'orders', o.id::text, null,
    jsonb_build_object('order_number', o.order_number, 'assignment_id', a.id, 'rider_id', dp.id, 'proof_id', v_id, 'size_bytes', v_size, 'mime_type', v_mime, 'retake', v_used > 0));
  return public._delivery_proof_state(a.id) || jsonb_build_object('ok', true, 'proof_id', v_id);
end $$;
revoke all on function public.rider_attach_delivery_proof(uuid, text) from public, anon;
grant execute on function public.rider_attach_delivery_proof(uuid, text) to authenticated;

-- 5. Staff exception: allow one delivery to be completed without a photo ----------------------------------
create or replace function public.admin_waive_delivery_proof(p_order_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare o public.orders; a public.delivery_assignments; v_reason text := trim(coalesce(p_reason, '')); v_id uuid;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if length(v_reason) < 10 then raise exception 'REASON_REQUIRED: Say why this delivery has no photo (at least 10 characters).'; end if;
  select * into o from public.orders where id = p_order_id for update;
  if o.id is null then raise exception 'ORDER_NOT_FOUND'; end if;
  select * into a from public.delivery_assignments where order_id = o.id and status = 'picked_up' order by created_at desc limit 1 for update;
  if a.id is null then raise exception 'NO_ACTIVE_DELIVERY: The rider has not picked up this order, or it is already delivered.'; end if;
  if exists (select 1 from public.delivery_partners where id = a.rider_id and user_id = auth.uid()) then
    raise exception 'FORBIDDEN: The rider on this order cannot waive their own photo.';
  end if;
  if exists (select 1 from public.delivery_proofs where assignment_id = a.id and kind = 'waiver' and superseded_at is null) then
    return jsonb_build_object('ok', true, 'already', true);
  end if;
  insert into public.delivery_proofs (order_id, assignment_id, rider_id, kind, reason, created_by)
  values (o.id, a.id, a.rider_id, 'waiver', left(v_reason, 500), auth.uid())
  returning id into v_id;
  perform public.audit('delivery.proof_waived', 'orders', o.id::text, null,
    jsonb_build_object('order_number', o.order_number, 'assignment_id', a.id, 'rider_id', a.rider_id, 'proof_id', v_id, 'reason', left(v_reason, 500)));
  return jsonb_build_object('ok', true, 'proof_id', v_id);
end $$;
revoke all on function public.admin_waive_delivery_proof(uuid, text) from public, anon;
grant execute on function public.admin_waive_delivery_proof(uuid, text) to authenticated;

-- 6. Completion asks for the photo first -----------------------------------------------------------------
-- The 0063 function keeps its body under a new name that no client role can call; the public name becomes a
-- thin gate in front of it. The gate answers before any code is looked at, so a missing photo never uses up
-- one of the customer's code tries.
do $$ begin
  if to_regprocedure('public._verify_delivery_otp_core(uuid, text, boolean, boolean)') is null then
    alter function public.verify_delivery_otp(uuid, text, boolean, boolean) rename to _verify_delivery_otp_core;
  end if;
end $$;
revoke all on function public._verify_delivery_otp_core(uuid, text, boolean, boolean) from public, anon, authenticated;

create or replace function public.verify_delivery_otp(p_assignment_id uuid, p_otp text, p_cash_collected boolean default false, p_upi_collected boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare a public.delivery_assignments; dp public.delivery_partners;
begin
  if public.get_setting_bool('delivery_photo_required', false) then
    select * into dp from public.delivery_partners where user_id = auth.uid();
    select * into a from public.delivery_assignments where id = p_assignment_id;
    if dp.id is not null and a.id is not null and a.rider_id = dp.id and a.status = 'picked_up' and not public._delivery_proof_ok(a.id) then
      return jsonb_build_object('ok', false, 'code', 'PROOF_REQUIRED', 'needs_proof', true, 'locked', false,
        'reason', 'Take a photo of the delivered order first.');
    end if;
  end if;
  return public._verify_delivery_otp_core(p_assignment_id, p_otp, p_cash_collected, p_upi_collected);
end $$;
revoke execute on function public.verify_delivery_otp(uuid, text, boolean, boolean) from public, anon;
grant execute on function public.verify_delivery_otp(uuid, text, boolean, boolean) to authenticated;

-- 7. Private bucket and its rules ------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    raise notice 'storage schema not present (local shim): skipping bucket setup';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('delivery-proofs', 'delivery-proofs', false, 5242880, array['image/jpeg','image/png','image/webp'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  execute 'drop policy if exists "rider uploads delivery proof" on storage.objects';
  execute 'drop policy if exists "read delivery proof" on storage.objects';
  execute $q$create policy "rider uploads delivery proof" on storage.objects for insert to authenticated
    with check (bucket_id = 'delivery-proofs' and public._can_upload_delivery_proof(name))$q$;
  execute $q$create policy "read delivery proof" on storage.objects for select to authenticated
    using (bucket_id = 'delivery-proofs' and public._can_read_delivery_proof(name))$q$;
  -- No update or delete rule: a stored photo cannot be replaced or removed by any client.
end $$;
