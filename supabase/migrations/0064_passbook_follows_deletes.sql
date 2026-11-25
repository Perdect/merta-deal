-- 0064: a product that was never sold can be deleted again.
--
-- The stock passbook (0048) refuses every UPDATE and DELETE so that no one can rewrite stock history.
-- But the passbook's own foreign keys act on it when something it points at is deleted:
--   inventory_id  -> inventory  ON DELETE CASCADE   (the listing goes, its rows go)
--   product_id    -> products   ON DELETE SET NULL
--   order_id      -> orders     ON DELETE SET NULL
--   actor_id      -> profiles   ON DELETE SET NULL
-- Those are DELETEs and UPDATEs on the passbook too, so the guard refused them and the whole delete
-- failed: Admin -> Products -> Delete answered "Passbook entries cannot be changed" for any product whose
-- stock had ever moved, even one that was never ordered (the Pizza King items, opening stock 50 each).
--
-- Now the guard lets through exactly what a foreign key does, and only from inside another statement's
-- cascade (pg_trigger_depth() > 1): the delete of a deleted listing's rows, and an update that changes
-- nothing but blanking those link columns. A statement aimed at the passbook itself is refused as before,
-- and so is any cascade that tries to change an amount, a balance, a note or who made the change.
-- A product with past orders still cannot be deleted: order_items -> products is ON DELETE RESTRICT.
-- Re-runnable.

create or replace function public.inventory_passbook_immutable()
returns trigger language plpgsql as $$
begin
  if pg_trigger_depth() > 1 then
    -- The listing itself is being deleted (inventory -> passbook cascade).
    if tg_op = 'DELETE' then return old; end if;
    -- A referenced row was deleted and its link is being blanked; nothing else may differ.
    if tg_op = 'UPDATE'
       -- physical_before / physical_after are generated: not yet computed in a BEFORE trigger, and recomputed anyway.
       and (to_jsonb(new) - 'product_id' - 'order_id' - 'actor_id' - 'physical_before' - 'physical_after')
         = (to_jsonb(old) - 'product_id' - 'order_id' - 'actor_id' - 'physical_before' - 'physical_after')
       and (new.product_id is null or new.product_id is not distinct from old.product_id)
       and (new.order_id is null or new.order_id is not distinct from old.order_id)
       and (new.actor_id is null or new.actor_id is not distinct from old.actor_id) then
      return new;
    end if;
  end if;
  raise exception 'PASSBOOK_IMMUTABLE: passbook entries are never changed; record a correction instead';
end $$;
