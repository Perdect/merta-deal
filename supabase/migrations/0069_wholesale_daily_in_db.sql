-- 0069 (28 Nov 2026): the site moved from Vercel to Hostinger, where vercel.json crons do not run. The daily
-- wholesale proposal run (/api/cron/wholesale at 02:30 UTC) is scheduled in the database instead. Housekeeping
-- and notifications already run from pg_cron every minute. Re-runnable.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'merta_wholesale_proposals';
    perform cron.schedule('merta_wholesale_proposals', '30 2 * * *', 'select public.generate_wholesale_proposals()');
  end if;
exception when others then
  raise notice 'pg_cron schedule skipped: %', sqlerrm;
end $$;
