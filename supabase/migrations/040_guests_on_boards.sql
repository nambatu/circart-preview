-- CIRCArt 040 — guests on the leaderboards (Admin, 30 Nov; task 66).
--
-- Before: only accounts with a username were ranked, so most players (guests) were
-- invisible and the boards looked empty. Now guests are ranked too, under their
-- display name. Their name comes back with a leading "~" so the app can show a small
-- "guest" tag (usernames can't contain "~"). Prizes stay with accounts: monthly
-- winners, monthly badges and the hall of fame keep using _run_ranked (accounts only).
-- Switching back = restore the old WHERE clauses below.

-- display name on the boards: username, or "~<display name>" for a guest
create function public._board_name(p public.profiles) returns text
language sql stable set search_path = public, pg_temp as $$
  select case when p.is_guest or p.username is null then '~' || p.display_name else p.username end
$$;

-- daily
create or replace function public._daily_ranked(p_date date)
returns table (player_id uuid, username text, score int, correct int, rk bigint)
language sql stable security definer set search_path = public as $$
  select gp.player_id, public._board_name(p), gp.score, gp.correct,
         rank() over (order by gp.score desc, gp.total_ms)
    from game_players gp join games g on g.id = gp.game_id join profiles p on p.id = gp.player_id
   where g.challenge_date = p_date and gp.answered > 0
$$;

-- all time (same as 009: every game counts, but only the best run per month)
create or replace function public._alltime_values()
returns table (player_id uuid, username text, points bigint, rk bigint)
language sql stable security definer set search_path = public as $$
  with pts as (
    select gp.player_id, gp.score::bigint s
      from game_players gp join games g on g.id = gp.game_id
     where gp.answered > 0 and g.kind <> 'run'
    union all
    select gp.player_id, max(gp.score)::bigint
      from game_players gp join games g on g.id = gp.game_id
     where g.kind = 'run' and g.status = 'finished'
     group by gp.player_id, g.run_month)
  select pts.player_id, public._board_name(p), sum(pts.s)::bigint, rank() over (order by sum(pts.s) desc)
    from pts join profiles p on p.id = pts.player_id
   group by pts.player_id, p.id
  having sum(pts.s) > 0
$$;

-- auction
create or replace function public._price_ranked()
returns table (player_id uuid, username text, value int, rk bigint)
language sql stable security definer set search_path = public, pg_temp as $$
  select b.player_id, public._board_name(p), b.best, rank() over (order by b.best desc)
    from public._price_best() b join public.profiles p on p.id = b.player_id
   where b.best > 0
$$;

-- monthly challenge: the visible board includes guests; _run_ranked (prizes) does not
create function public._run_board(p_month date)
returns table (player_id uuid, username text, value int, rk bigint)
language sql stable security definer set search_path = public as $$
  select b.player_id, public._board_name(p), b.best, rank() over (order by b.best desc)
    from _run_best(p_month) b join profiles p on p.id = b.player_id
   where b.best > 0
$$;

create or replace function public.monthly_leaderboard(p_month date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me     uuid := _me();
  m      date := date_trunc('month', coalesce(p_month, _today()))::date;
  rule   monthly_challenges := _month_rule(m);
  v_rank bigint; v_val int; v_best int; v_runs bigint;
begin
  select rk, value into v_rank, v_val from _run_board(m) where player_id = me;
  select best, runs into v_best, v_runs from _run_best(m) where player_id = me;
  return jsonb_build_object(
    'month', m, 'title', rule.title, 'description', rule.description, 'metric', 'best_run',
    'title_de', rule.title_de, 'description_de', rule.description_de,
    'days_left', greatest(0, ((m + interval '1 month')::date - _today())),
    'players', (select count(*) from _run_board(m)),
    'entries', (select coalesce(jsonb_agg(jsonb_build_object('rank', rk, 'username', username,
                  'value', value, 'is_me', player_id = me) order by rk, username), '[]')
                from (select * from _run_board(m) order by rk limit 50) t),
    'me', case when v_best is null then null else jsonb_build_object(
            'rank', v_rank, 'value', coalesce(v_val, v_best), 'best', v_best, 'runs', v_runs,
            'ranked', v_rank is not null) end);
end $$;

create or replace function public.run_summary() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me     uuid := _me();
  m      date := date_trunc('month', _today())::date;
  rule   monthly_challenges := _month_rule(_today());
  v_rank bigint; v_val int; v_best int; v_runs bigint;
  a_user text; a_val int;
  act    uuid;
begin
  select rk, value into v_rank, v_val from _run_board(m) where player_id = me;
  select best, runs into v_best, v_runs from _run_best(m) where player_id = me;
  if v_rank is not null then
    select username, value into a_user, a_val from _run_board(m) where value > v_val order by value, username limit 1;
  end if;
  select g.id into act from games g join game_players gp on gp.game_id = g.id and gp.player_id = me
   where g.kind = 'run' and g.status = 'playing' and g.run_month = m and g.turn_deadline > _now()
   order by g.created_at desc limit 1;
  return jsonb_build_object(
    'month', m, 'title', rule.title, 'description', rule.description,
    'title_de', rule.title_de, 'description_de', rule.description_de,
    'days_left', greatest(0, ((m + interval '1 month')::date - _today())),
    'players', (select count(*) from _run_board(m)),
    'best', v_best, 'runs', coalesce(v_runs, 0), 'rank', v_rank,
    'above', case when a_user is null then null else jsonb_build_object('username', a_user, 'value', a_val) end,
    'active', act, 'server_now', _now());
end $$;

revoke execute on function public._board_name(public.profiles) from public, anon, authenticated;
revoke execute on function public._run_board(date) from public, anon, authenticated;
revoke execute on function public._daily_ranked(date) from public, anon, authenticated;
revoke execute on function public._alltime_values() from public, anon, authenticated;
revoke execute on function public._price_ranked() from public, anon, authenticated;
