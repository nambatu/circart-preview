-- CIRCArt 037 — the daily reminder fits the story of the day (Admin, 29 Nov).
--
-- On a story day the push names the story ("Today's story: Painting power 🎨")
-- and its body is a short teaser written with the story (daily_themes.push_text,
-- push_text_de; the story agent writes it, players never do). Without a teaser
-- the first sentence of the intro is used. Normal days keep the old text.
-- Only new columns and a new version of queue_daily_reminders(); no rows change.

alter table public.daily_themes add column if not exists push_text    text;
alter table public.daily_themes add column if not exists push_text_de text;

-- first sentence of a text, at most ~140 characters
create or replace function public._first_sentence(p text) returns text
language sql immutable set search_path = public, pg_temp as $$
  select case when p is null or btrim(p) = '' then null
              else left(coalesce(substring(btrim(p) from '^(.+?[.!?])(\s|$)'), btrim(p)), 140) end
$$;

create or replace function public.queue_daily_reminders() returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_day  date := public._today();
  v_key  int  := to_char(public._today(), 'YYYYMMDD')::int;
  v_game uuid;
  th     public.daily_themes;
  n int;
begin
  select id into v_game from public.games where kind = 'daily' and challenge_date = v_day;
  select * into th from public.daily_themes where day = v_day;
  insert into public.push_outbox (player_id, kind, game_id, turn, title, body, url)
  select p.id, 'daily', null, v_key,
         case when th.day is not null and p.push_lang = 'de'
                then 'Die Geschichte des Tages: ' || coalesce(th.title_de, th.title) || ' 🎨'
              when th.day is not null
                then 'Today''s story: ' || th.title || ' 🎨'
              when p.push_lang = 'de' then 'Die Daily wartet 🎨'
              else 'Today''s daily is waiting 🎨' end,
         case when th.day is not null and p.push_lang = 'de'
                then coalesce(nullif(btrim(th.push_text_de), ''), public._first_sentence(th.intro_de),
                              nullif(btrim(th.push_text), ''), public._first_sentence(th.intro))
              when th.day is not null
                then coalesce(nullif(btrim(th.push_text), ''), public._first_sentence(th.intro))
              when p.push_lang = 'de' then 'Ein paar Minuten, ein paar Bilder. Wo gehören sie auf den Zeitstrahl?'
              else 'A few minutes, a few paintings. Where do they go on the timeline?' end,
         './'
    from public.profiles p
   where p.push_daily_hour is not null
     and p.push_daily_hour = extract(hour from public._now() at time zone coalesce(p.time_zone, 'Europe/Vienna'))
     and exists (select 1 from public.push_subscriptions s where s.player_id = p.id)
     and not exists (select 1 from public.game_players gp
                      where gp.game_id = v_game and gp.player_id = p.id and gp.answered > 0)
     and not exists (select 1 from public.push_outbox o
                      where o.player_id = p.id and o.kind = 'daily' and o.turn = v_key);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.queue_daily_reminders() from public, anon, authenticated;
revoke execute on function public._first_sentence(text) from public, anon, authenticated;
