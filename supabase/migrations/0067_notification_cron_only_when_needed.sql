-- 0067 (26 Nov 2026, owner's OK): the every-minute notification sender calls the website only when there is
-- something to send. It used to call /api/cron/notifications 1,440 times a day even when idle, which spent the
-- Vercel Hobby plan's function CPU allowance. Work for that route is:
--   * a notification whose push has not gone yet (sent_push = false); pushes older than 30 min are never sent;
--   * a new-order alert from the last hour (push / WhatsApp / email, with retries for a failed channel).
-- Escalating unattended orders also runs in run_order_housekeeping() (its own every-minute job), so nothing
-- depends on this call for that. The daily Vercel crons stay as a fallback. Re-runnable.
create or replace function public.run_notification_cron()
returns boolean language plpgsql security definer set search_path to 'public' as $function$
declare v_url text := public.get_setting('notifications_cron_url') #>> '{}'; v_secret text := public.get_setting('notifications_cron_secret') #>> '{}';
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then return false; end if;
  if not exists (select 1 from pg_extension where extname = 'pg_net') then return false; end if;
  -- Nothing waiting: do not wake the website.
  if not exists (
    select 1 from public.notifications n
    where n.created_at > now() - interval '65 minutes'
      and (n.sent_push = false or n.type = 'new_order')
  ) then return false; end if;
  -- Dynamic SQL: the function must compile on databases without pg_net.
  execute format('select net.http_get(url := %L, headers := %L::jsonb, timeout_milliseconds := 8000)', v_url, jsonb_build_object('Authorization', 'Bearer ' || v_secret)::text);
  return true;
end $function$;
