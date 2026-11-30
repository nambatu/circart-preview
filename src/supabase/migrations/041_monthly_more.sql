-- CIRCArt 041 — the monthly challenge gets played more (Admin, 30 Nov; task 67).
--
-- 1. hall_of_fame(): the top 3 of every finished month in one call, newest first,
--    for Ranks → Month. Accounts only, like monthly_winners (010): it reads _run_ranked,
--    never the guest-inclusive _run_board from 040.
-- 2. queue_run_reminders(): one push in the last 3 days of the month ("3 days left,
--    you're #5") for players who have played the monthly challenge at least once.
--    At most once per player per month, at 17:00 in the player's own time zone,
--    in their push language. Its kind 'run_end' sits under the "invites and
--    challenges" switch (push_invites) in _push_allowed.
-- No existing rows are changed.

-- ─── 1. hall of fame ───────────────────────────────────────────────────────

create function public.hall_of_fame() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  me  uuid := public._me();
  cur date := date_trunc('month', public._today())::date;
begin
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'month', m.month, 'title', (public._month_rule(m.month)).title,
            'title_de', (public._month_rule(m.month)).title_de,
            'entries', (select coalesce(jsonb_agg(jsonb_build_object('rank', r.rk, 'username', r.username,
                          'value', r.value, 'is_me', r.player_id = me) order by r.rk, r.username), '[]')
                          from public._run_ranked(m.month) r where r.rk <= 3))
            order by m.month desc), '[]')
            from (select distinct g.run_month as month from public.games g
                   where g.kind = 'run' and g.status = 'finished' and g.run_month < cur
                   order by 1 desc limit 36) m
           where exists (select 1 from public._run_ranked(m.month)));
end $$;

-- ─── 2. "3 days left" reminder ─────────────────────────────────────────────

create or replace function public._push_allowed() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.profiles;
begin
  select * into p from public.profiles where id = new.player_id;
  if new.kind in ('turn', 'reminder', 'finished', 'joined', 'nobody_joined') and not coalesce(p.push_turns, true) then return null; end if;
  if new.kind in ('invite', 'new_challenge', 'run_end') and not coalesce(p.push_invites, true) then return null; end if;
  if new.kind = 'daily' and p.push_daily_hour is null then return null; end if;
  return new;
end $$;

-- cron every hour; returns how many reminders were queued
create function public.queue_run_reminders() returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  m    date := date_trunc('month', public._today())::date;
  left_days int := ((m + interval '1 month')::date - public._today());
  v_key int := to_char(m, 'YYYYMM')::int;
  n int;
begin
  if left_days > 3 or left_days < 1 then return 0; end if;
  insert into public.push_outbox (player_id, kind, game_id, turn, title, body, url)
  select p.id, 'run_end', null, v_key,
         case when p.push_lang = 'de'
              then case when left_days = 1 then 'Letzter Tag im Monats-Run' else 'Noch ' || left_days || ' Tage im Monats-Run' end
              else case when left_days = 1 then 'Last day of the Monthly Run' else left_days || ' days left in the Monthly Run' end end,
         case when b.rk is null then
                case when p.push_lang = 'de' then 'Noch ist Zeit für einen Run. Ein guter Run reicht für einen Platz auf der Liste.'
                     else 'There''s still time for a run. One good run is enough to get on the board.' end
              when b.rk = 1 then
                case when p.push_lang = 'de' then 'Du bist auf Platz 1. Kann dich noch jemand einholen?'
                     else 'You''re #1 right now. Can anyone still catch you?' end
              else
                case when p.push_lang = 'de' then 'Du bist auf Platz ' || b.rk || '. Ein Run noch, um nach oben zu klettern?'
                     else 'You''re #' || b.rk || ' right now. One more run to climb higher?' end end,
         './'
    from public.profiles p
    left join public._run_board(m) b on b.player_id = p.id
   where exists (select 1 from public.push_subscriptions s where s.player_id = p.id)
     and exists (select 1 from public.games g join public.game_players gp on gp.game_id = g.id
                  where g.kind = 'run' and gp.player_id = p.id)
     and extract(hour from public._now() at time zone coalesce(p.time_zone, 'Europe/Vienna')) >= 17
     and not exists (select 1 from public.push_outbox o
                      where o.player_id = p.id and o.kind = 'run_end' and o.turn = v_key);
  get diagnostics n = row_count;
  return n;
end $$;

-- ─── rights ────────────────────────────────────────────────────────────────

revoke execute on function public.hall_of_fame() from public, anon, authenticated;
revoke execute on function public._push_allowed() from public, anon, authenticated;
revoke execute on function public.queue_run_reminders() from public, anon, authenticated;
grant execute on function public.hall_of_fame() to authenticated;
