-- CIRCArt 038 — "unknown" as a wrong artist answer too (Admin, 30 Nov; task 64).
--
-- Some story cards have no known artist ("Unknown master", "Unknown English artist",
-- "Unknown (Roman)"). Until now the three wrong answers were always real names, so an
-- "unknown" option was always the right one. Now, for works made before 1700 (when
-- anonymous art is plausible), roughly one card in three swaps one wrong answer for an
-- "unknown" option that fits the period. Cards whose real artist is unknown keep three
-- named artists as wrong answers. Only new deals use this; dealt games stay as they are.

create or replace function public._artist_options(c public.cards) returns text[]
language sql volatile set search_path = public as $$
  with named as (
    select artist from (select artist, min(abs(year - c.year)) as dist
                          from cards where active and artist <> c.artist
                           and artist not ilike 'unknown%' group by artist) s
     order by (dist > 150), random() limit 3
  ),
  decoy as (
    select case when c.year < 400 then 'Unknown (Roman)'
                when c.year < 1500 then 'Unknown master'
                else 'Unknown artist' end as name
     where c.year < 1700 and c.artist not ilike 'unknown%' and random() < 0.35
  ),
  wrong as (
    select name from decoy
    union all
    select artist from (select artist, row_number() over () rn from named) n
     where rn <= 3 - (select count(*) from decoy)
  )
  select array_agg(name order by random()) from (
    select c.artist as name
    union all
    select name from wrong
  ) t
$$;

revoke execute on function public._artist_options(public.cards) from public, anon, authenticated;
