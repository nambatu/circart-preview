-- CIRCArt 042 — packs on top of the base deck in games with friends (Admin, 30 Nov; task 69).
--
-- The host of a live or async game can add card packs they have unlocked. The
-- other players don't need to own them. The packs are saved on the game while it
-- is still in the lobby, and _deal() then mixes those pack cards into the base deck
-- for this one game. Daily, Monthly Run and challenges never set packs, so they
-- stay base deck only. Solo packs are mixed on the phone (packs.js), not here.
-- Only a new column is added; no existing rows are changed.

alter table public.games add column if not exists packs text[];

-- ─── the host picks packs (only unlocked ones, only in the lobby) ─────────────
create or replace function public.set_game_packs(p_game uuid, p_packs text[]) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me  uuid := public._me();
  g   public.games;
  v   text[];
begin
  select * into g from public.games where id = p_game for update;
  if g.id is null or not exists (select 1 from public.game_players where game_id = g.id and player_id = me) then
    raise exception 'game_not_found';
  end if;
  if g.host_id is distinct from me then raise exception 'not_host'; end if;
  if g.status <> 'lobby' or g.kind not in ('live', 'async') then raise exception 'game_started'; end if;
  v := array(select distinct x from unnest(coalesce(p_packs, '{}')) x where x is not null order by x);
  if cardinality(v) > 20 then raise exception 'bad_settings'; end if;
  if exists (select 1 from unnest(v) x
              where not exists (select 1 from public.player_packs pp where pp.player_id = me and pp.pack_id = x)) then
    raise exception 'pack_locked';
  end if;
  update public.games set packs = case when cardinality(v) = 0 then null else v end, updated_at = public._now()
   where id = g.id;
  return public._game_packs_json(case when cardinality(v) = 0 then null else v end);
end $$;

-- [{id, title, title_de}] for the lobby and for loading German card texts
create or replace function public._game_packs_json(p_packs text[]) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'title', k.title, 'title_de', k.title_de) order by k.sort, k.id), '[]')
    from public.packs k where k.id = any(coalesce(p_packs, '{}'))
$$;

-- game_options() from 020 plus the packs
create or replace function public.game_options(p_game uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare g games;
begin
  select * into g from games where id = p_game;
  if g.id is null or not exists (select 1 from game_players where game_id = g.id and player_id = _me()) then
    raise exception 'game_not_found';
  end if;
  return jsonb_build_object('artist_bonus', g.artist_bonus, 'movement_bonus', g.movement_bonus,
                            'timer', g.timed, 'seconds', case when g.timed then g.answer_seconds end,
                            'packs', _game_packs_json(g.packs));
end $$;

-- a rematch keeps the host's settings (018), now the packs too
create or replace function public._rematch_keeps_options() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.rematch_id is distinct from old.rematch_id and new.rematch_id is not null then
    update games set artist_bonus = new.artist_bonus, movement_bonus = new.movement_bonus,
                     timed = new.timed, answer_seconds = new.answer_seconds, packs = new.packs
     where id = new.rematch_id and status = 'lobby';
  end if;
  return null;
end $$;

-- ─── _deal() from 002: the pool is the active deck plus this game's packs ────
create or replace function public._deal(p_game uuid, p_avoid text[], p_filter jsonb default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  g         games;
  t         float;
  r         float;
  want      int;
  pick      cards;
  chosen    text[] := '{}';
  recent    text[] := '{}';
  last_dec  int;
  f         jsonb := coalesce(p_filter, '{}');
  extra     text[];
begin
  select * into g from games where id = p_game;
  delete from game_cards where game_id = p_game;
  -- packs only ever count in games with friends
  extra := case when g.kind in ('live', 'async') then coalesce(g.packs, '{}') else '{}' end;

  create temp table if not exists _pool (like cards) on commit drop;
  truncate _pool;
  insert into _pool select * from cards c
   where (c.active or (c.pack_id is not null and c.pack_id = any(extra)))
     and (f->>'year_min' is null or c.year >= (f->>'year_min')::int)
     and (f->>'year_max' is null or c.year <= (f->>'year_max')::int)
     and (f->'movements' is null or c.movement = any(array(select jsonb_array_elements_text(f->'movements'))));
  if (select count(*) from _pool) < g.card_count + 1 then
    truncate _pool;                                   -- theme too narrow: use the whole deck
    insert into _pool select * from cards c where c.active or (c.pack_id is not null and c.pack_id = any(extra));
  end if;

  select * into pick from _pool c
   order by (c.tier = 3 or c.year not between 1600 and 1950), (c.id = any(p_avoid)), random() limit 1;
  if pick.id is null then raise exception 'deck_too_small'; end if;
  insert into game_cards (game_id, position, card_id) values (p_game, 0, pick.id);
  chosen := array[pick.id]; recent := array[pick.artist]; last_dec := pick.year / 10;

  for i in 1..g.card_count loop
    t := (i - 1)::float / greatest(g.card_count - 1, 1);
    r := random();
    want := case when r < 0.45 - 0.45 * t then 3 when r < 0.90 - 0.45 * t then 2 else 1 end;
    pick := null;
    select * into pick from _pool c
     where not (c.id = any(chosen))
     order by (c.artist = any(recent)), (c.tier <> want), (c.id = any(p_avoid)),
              (c.year / 10 = last_dec), random()
     limit 1;
    if pick.id is null then raise exception 'deck_too_small'; end if;
    insert into game_cards (game_id, position, card_id, artist_options)
    values (p_game, i, pick.id, _artist_options(pick));
    chosen := chosen || pick.id;
    recent := (array[pick.artist] || recent)[1:3];
    last_dec := pick.year / 10;
  end loop;
end $$;

revoke execute on function public.set_game_packs(uuid, text[]), public._game_packs_json(text[]),
  public._deal(uuid, text[], jsonb) from public, anon, authenticated;
grant execute on function public.set_game_packs(uuid, text[]) to authenticated;
