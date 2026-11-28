-- 0070 (28 Nov 2026): undo the rupee-sign text damage for good (the rupee sign showing as three odd characters). Cause: SQL pasted through the Mac clipboard
-- (pbcopy without a UTF-8 locale) turns every UTF-8 symbol into Mac-Roman garbage, which is how 0052-era
-- functions got the damaged rupee sign and why 0066's own fix (and 0068) arrived damaged too. This file is pure ASCII: every
-- symbol is written as a U& escape, so no clipboard can change it. Re-runnable; changes nothing when clean.
do $$
declare
  pairs text[][] := array[
    [U&'\201A\00C7\03C0', U&'\20B9'],   -- rupee
    [U&'\00AC\2211',      U&'\00B7'],   -- middle dot
    [U&'\201A\00C4\00EE', U&'\2014'],   -- em dash
    [U&'\201A\00C4\00EC', U&'\2013'],   -- en dash
    [U&'\201A\00C4\00B6', U&'\2026'],   -- ellipsis
    [U&'\201A\00C4\00F4', U&'\2019'],   -- right single quote
    [U&'\201A\00C4\00FA', U&'\201C'],   -- left double quote
    [U&'\201A\00C4\00F9', U&'\201D'],   -- right double quote
    [U&'\201A\00DC\00ED', U&'\2192'],   -- arrow
    [U&'\201A\00FA\00EC', U&'\2713'],   -- tick
    [U&'\221A\00F3',      U&'\00D7']    -- times
  ];
  r record; def text; i int; n int := 0; pat text := '';
begin
  for i in 1 .. array_length(pairs, 1) loop pat := pat || case when i > 1 then '|' else '' end || pairs[i][1]; end loop;
  for r in select p.oid from pg_proc p join pg_namespace s on s.oid = p.pronamespace
           where s.nspname = 'public' and p.prokind = 'f' and p.prosrc ~ pat loop
    def := pg_get_functiondef(r.oid);
    for i in 1 .. array_length(pairs, 1) loop def := replace(def, pairs[i][1], pairs[i][2]); end loop;
    execute def; n := n + 1;
  end loop;
  raise notice '0070: repaired % functions', n;

  for i in 1 .. array_length(pairs, 1) loop
    update public.notifications set title = replace(title, pairs[i][1], pairs[i][2]), body = replace(body, pairs[i][1], pairs[i][2])
      where strpos(title, pairs[i][1]) > 0 or strpos(body, pairs[i][1]) > 0;
    update public.settings set label = replace(label, pairs[i][1], pairs[i][2]), description = replace(description, pairs[i][1], pairs[i][2])
      where strpos(coalesce(label, ''), pairs[i][1]) > 0 or strpos(coalesce(description, ''), pairs[i][1]) > 0;
  end loop;
end $$;
