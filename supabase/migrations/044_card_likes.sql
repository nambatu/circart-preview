-- CIRCArt 044 — likes and the Favourites gallery (Admin, 17 Dec).
--
-- A player can like any card picture (♡). Liked cards show up in Gallery → Favourites.
-- The card is found like in 043: by its id, by game + position (only the player's own
-- games), or by the picture's file name (art/<key>.jpg or images/<source id>.jpg).
-- Likes move along when a guest signs in to an account, are part of "Download my data",
-- and are deleted with the account. The server also knows how often each card is liked
-- (for a later "most loved" list); players only ever see their own likes.

create table public.card_likes (
  player_id  uuid not null references public.profiles(id) on delete cascade,
  source_id  text not null check (char_length(source_id) <= 120),
  created_at timestamptz not null default now(),
  primary key (player_id, source_id)
);
create index card_likes_source on public.card_likes (source_id);
alter table public.card_likes enable row level security;
revoke all on public.card_likes from anon, authenticated;

-- which card: id, game + position, or picture (same rules as 043)
create function public._resolve_card(p_me uuid, p_source_id text, p_context jsonb) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  c   jsonb := case when jsonb_typeof(p_context) = 'object' then p_context else '{}' end;
  sid text;
  img text := left(c->>'image', 160);
begin
  if p_source_id is not null and char_length(p_source_id) <= 120
     and exists (select 1 from cards where source_id = p_source_id) then
    return p_source_id;
  end if;
  if p_me is not null and (c->>'game') ~ '^[0-9a-f-]{36}$' and jsonb_typeof(c->'position') = 'number'
     and exists (select 1 from game_players where game_id = (c->>'game')::uuid and player_id = p_me) then
    select cd.source_id into sid from game_cards gc join cards cd on cd.id = gc.card_id
     where gc.game_id = (c->>'game')::uuid and gc.position = (c->>'position')::int;
    if sid is not null then return sid; end if;
  end if;
  if img ~ '^art/[A-Za-z0-9_-]+\.jpg$' then
    select source_id into sid from cards where split_part(image_url, '?', 1) like '%/' || img limit 1;
  elsif img ~ '^images/[A-Za-z0-9_.-]+\.jpg$' then
    select source_id into sid from cards where source_id = regexp_replace(img, '^images/(.*)\.jpg$', '\1') limit 1;
  end if;
  return sid;
end $$;

-- p_on: true = like, false = unlike
create function public.like_card(p_source_id text, p_context jsonb, p_on boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := public._me(); sid text;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  sid := public._resolve_card(me, p_source_id, p_context);
  if sid is null then raise exception 'card_not_found'; end if;
  if coalesce(p_on, true) then
    if (select count(*) from card_likes where player_id = me) >= 2000 then raise exception 'too_many_requests'; end if;
    insert into card_likes (player_id, source_id) values (me, sid) on conflict do nothing;
  else
    delete from card_likes where player_id = me and source_id = sid;
  end if;
  return jsonb_build_object('source_id', sid, 'liked', coalesce(p_on, true));
end $$;

-- my liked cards, newest first, with what the Favourites gallery shows
create function public.my_likes() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'source_id', l.source_id, 'title', c.title, 'artist', c.artist, 'year', c.year,
           'image_url', c.image_url, 'liked_at', l.created_at) order by l.created_at desc), '[]')
    from card_likes l join cards c on c.source_id = l.source_id
   where l.player_id = public._me()
$$;

-- guest → account: likes come along (wraps the 031 version)
alter function public.finish_guest_transfer(text) rename to _finish_guest_transfer_031;
revoke execute on function public._finish_guest_transfer_031(text) from public, anon, authenticated;

create function public.finish_guest_transfer(p_token text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := public._me(); guest uuid; res jsonb;
begin
  select guest_id into guest from public.guest_transfers where token = p_token;
  res := public._finish_guest_transfer_031(p_token);
  if coalesce((res->>'moved')::boolean, false) and guest is not null and guest <> me then
    insert into public.card_likes (player_id, source_id, created_at)
    select me, source_id, created_at from public.card_likes where player_id = guest
    on conflict do nothing;
    delete from public.card_likes where player_id = guest;
  end if;
  return res;
end $$;

-- "Download my data": add the likes (wraps the 035 version)
alter function public.export_my_data() rename to _export_my_data_035;
revoke execute on function public._export_my_data_035() from public, anon, authenticated;

create function public.export_my_data() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return public._export_my_data_035() || jsonb_build_object(
    'card_likes', (select coalesce(jsonb_agg(jsonb_build_object('card', source_id, 'liked_at', created_at)
                     order by created_at), '[]') from public.card_likes where player_id = public._me()));
end $$;

revoke execute on function public._resolve_card(uuid, text, jsonb) from public, anon, authenticated;
revoke execute on function public.like_card(text, jsonb, boolean) from public, anon, authenticated;
revoke execute on function public.my_likes() from public, anon, authenticated;
revoke execute on function public.finish_guest_transfer(text) from public, anon, authenticated;
revoke execute on function public.export_my_data() from public, anon, authenticated;
grant execute on function public.like_card(text, jsonb, boolean) to authenticated;
grant execute on function public.my_likes() to authenticated;
grant execute on function public.finish_guest_transfer(text) to authenticated;
grant execute on function public.export_my_data() to authenticated;
