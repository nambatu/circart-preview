-- CIRCArt 043 — every report knows its card (Admin, 17 Dec).
--
-- Reports from online games (daily, monthly challenge, games with friends) never carried
-- the card, and reports sent before a card was revealed carried nothing at all. Now the app
-- sends what identifies the card without showing it to the player:
--   · game + position (online games): the server looks the card up, but only for a game
--     the reporting player is in;
--   · the picture's file name (enlarged view, "Report a problem with this picture"):
--     art/<key>.jpg or images/<source id>.jpg.
-- The context also keeps the game kind and the screen. Same rate limits and checks as 024.

create or replace function public.submit_feedback(
  p_topic text, p_message text, p_card_source_id text default null, p_context jsonb default '{}')
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  me   uuid := auth.uid();
  c    jsonb := case when jsonb_typeof(p_context) = 'object' then p_context else '{}' end;
  ctx  jsonb;
  fid  bigint;
  v_game uuid;
  v_pos  int;
  v_img  text := left(c->>'image', 160);
begin
  if me is not null and (select count(*) from feedback
                         where player_id = me and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'too_much_feedback';
  end if;
  if me is null and ((select count(*) from feedback
                      where player_id is null and created_at > now() - interval '1 minute') >= 20
                  or (select count(*) from feedback
                      where player_id is null and created_at > now() - interval '1 day') >= 300) then
    raise exception 'too_much_feedback';
  end if;
  if p_card_source_id is not null and char_length(p_card_source_id) > 120 then
    raise exception 'bad_feedback';
  end if;
  if p_card_source_id is not null and not exists (select 1 from cards where source_id = p_card_source_id) then
    p_card_source_id := null;
  end if;

  -- online game: game + position -> card, only for the reporter's own games
  if p_card_source_id is null and me is not null and (c->>'game') ~ '^[0-9a-f-]{36}$'
     and jsonb_typeof(c->'position') = 'number' then
    v_game := (c->>'game')::uuid;
    v_pos := (c->>'position')::int;
    if exists (select 1 from game_players where game_id = v_game and player_id = me) then
      select cd.source_id into p_card_source_id
        from game_cards gc join cards cd on cd.id = gc.card_id
       where gc.game_id = v_game and gc.position = v_pos;
    end if;
  end if;

  -- a picture: art/<key>.jpg (year-free copies) or images/<source id>.jpg
  if p_card_source_id is null and v_img is not null then
    if v_img ~ '^art/[A-Za-z0-9_-]+\.jpg$' then
      select source_id into p_card_source_id from cards
       where split_part(image_url, '?', 1) like '%/' || v_img limit 1;
    elsif v_img ~ '^images/[A-Za-z0-9_.-]+\.jpg$' then
      select source_id into p_card_source_id from cards
       where source_id = regexp_replace(v_img, '^images/(.*)\.jpg$', '\1') limit 1;
    end if;
  end if;

  ctx := jsonb_strip_nulls(jsonb_build_object(
    'round',    case when jsonb_typeof(c->'round') = 'number' then c->'round' end,
    'position', case when jsonb_typeof(c->'position') = 'number' then c->'position' end,
    'kind',     left(c->>'kind', 20),
    'screen',   left(c->>'screen', 40),
    'image',    v_img,
    'page',     nullif(left(split_part(split_part(c->>'page', '#', 1), '?', 1), 300), ''),
    'ua',       left(c->>'ua', 200),
    'app',      left(c->>'app', 40)));
  insert into feedback (player_id, topic, message, card_source_id, context)
  values (me, left(trim(p_topic), 60), trim(p_message), p_card_source_id, ctx)
  returning id into fid;
  return fid;
end $$;
