// 041: hall of fame (top 3 of every past month, accounts only) + "3 days left" run reminder.
// 032: Wave 2 — Live Waiting Room, Call-It (+25), Reactions, Round Results (Task 32)
// and Friendships, Read-Only Friend Profile, Friends Leaderboards, Invites & Challenges (Tasks 33 & 44).
// Usage: node friends_live.test.mjs <migrations dir> <deck.sql>
import { PGlite } from "@electric-sql/pglite";
import fs from "fs";

const [DIR, DECK] = process.argv.slice(2);
const db = new PGlite();
let failures = 0;
const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) failures++; };

await db.exec(`
  create role anon; create role authenticated; create role service_role;
  grant usage on schema public to anon, authenticated, service_role;
  create schema auth; grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text,
    is_anonymous boolean default false, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;`);
for (const f of fs.readdirSync(DIR).filter(f => /^0\d\d_.*\.sql$/.test(f)).sort()) {
  await db.exec(fs.readFileSync(`${DIR}/${f}`, "utf8"));
}
await db.exec(fs.readFileSync(DECK, "utf8"));

let clock;
const setClock = async iso => {
  clock = new Date(iso).getTime();
  await db.exec(`set circart.test_now = '${new Date(clock).toISOString()}'`);
};
const advance = s => setClock(new Date(clock + s * 1000).toISOString());
const realClock = () => db.exec(`set circart.test_now = ''`);

const users = {};
const signUp = async (n, anon = false, email = null) => {
  users[n] = (await db.query(
    `insert into auth.users (is_anonymous, email) values ($1, $2) returning id`,
    [anon, email]
  )).rows[0].id;
  return users[n];
};

async function as(who, sql, params = [], role = "authenticated") {
  await db.exec(`reset role; set request.jwt.claim.sub = '${who ? users[who] : ""}'; set role ${role};`);
  try {
    return (await db.query(sql, params)).rows;
  } finally {
    await db.exec("reset role");
  }
}

async function asService(sql, params = []) {
  await db.exec(`reset role; set request.jwt.claim.sub = ''; set role service_role;`);
  try {
    return (await db.query(sql, params)).rows;
  } finally {
    await db.exec("reset role");
  }
}

const call = async (who, fn, ...args) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(",");
  return Object.values((await as(who, `select public.${fn}(${ph}) r`, args))[0])[0];
};
const callAnon = async (fn, ...args) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(",");
  return Object.values((await as(null, `select public.${fn}(${ph}) r`, args, "anon"))[0])[0];
};
const callService = async (fn, ...args) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(",");
  return Object.values((await asService(`select public.${fn}(${ph}) r`, args))[0])[0];
};
const err = async f => { try { await f(); return ""; } catch (e) { return e.message; } };
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
const q1 = async (sql, p = []) => (await q(sql, p))[0];

async function rightSlot(game, pos) {
  const r = await q1(
    `select c.year, c.artist, public._years_before($1,$2) ys
       from public.game_cards gc join public.cards c on c.id=gc.card_id
      where gc.game_id=$1 and gc.position=$2`,
    [game, pos]
  );
  return { slot: r.ys.filter(y => y < r.year).length, n: r.ys.length, artist: r.artist, year: r.year };
}
const wrongSlot = rs => (rs.slot === 0 ? rs.n : 0);

async function playDaily(who, { cards = 10, wrong = [], secs = 3 } = {}) {
  const g = await call(who, "play_daily");
  for (let k = 0; k < cards; k++) {
    const c = await call(who, "next_card", g.id);
    if (c.wait) break;
    const rs = await rightSlot(g.id, c.position);
    await advance(secs);
    await call(who, "answer", g.id, c.position, wrong.includes(c.position) ? wrongSlot(rs) : rs.slot);
  }
  return g;
}

async function playRun(who, { wrongAt = [1, 2, 3], secs = 3, max = 100 } = {}) {
  const g = await call(who, "start_run");
  for (let k = 1; k <= max; k++) {
    const c = await call(who, "next_card", g.id);
    if (c.wait) break;
    const rs = await rightSlot(g.id, c.position);
    await advance(secs);
    await call(who, "answer", g.id, c.position, wrongAt.includes(k) ? wrongSlot(rs) : rs.slot);
  }
  return call(who, "get_game", g.id);
}

const sub = n => call(n, "save_push_subscription", `https://fcm.googleapis.com/fcm/send/${n}`, "k".repeat(80), "a".repeat(20), null);
const outbox = async (n, kind = "run_end") => q(`select * from push_outbox where player_id = $1 and kind = $2`, [users[n], kind]);

await signUp("gina", true);                         // guest
for (const n of ["acc", "acc2", "acc3", "idle"]) {
  await signUp(n, false, `${n}@example.org`);
  await call(n, "update_profile", n.toUpperCase(), n);
}

console.log("1. hall of fame");
await setClock("2026-10-10T12:00:00+02:00");
await playRun("acc", { wrongAt: [5, 6, 7], secs: 1 });
await playRun("gina", { wrongAt: [9, 10, 11], secs: 1 });   // best of October, but a guest
await setClock("2026-11-10T12:00:00+01:00");
await playRun("acc2", { wrongAt: [6, 7, 8], secs: 1 });
await playRun("acc3", { wrongAt: [3, 4, 5], secs: 1 });
await playRun("acc", { wrongAt: [2, 3, 4], secs: 1 });
let h = await call("acc", "hall_of_fame");
ok(Array.isArray(h) && h.length === 1 && h[0].month === "2026-10-01", "only finished months (November is still running)");
ok(h[0].entries.length === 1 && h[0].entries[0].username === "acc" && h[0].entries[0].rank === 1 && h[0].entries[0].is_me,
   `accounts only: the guest is left out (${JSON.stringify(h[0].entries)})`);
await setClock("2026-12-02T12:00:00+01:00");
h = await call("acc3", "hall_of_fame");
ok(h.length === 2 && h[0].month === "2026-11-01" && h[1].month === "2026-10-01", "newest month first");
ok(h[0].entries.length === 3 && h[0].entries.map(e => e.rank).join() === "1,2,3" && h[0].entries.some(e => e.is_me),
   `November has three medals (${h[0].entries.map(e => e.username).join(", ")})`);
ok(typeof h[0].title === "string" && "title_de" in h[0], "each month has its theme");
const wNov = await call("acc", "monthly_winners", "2026-11-01");
ok(JSON.stringify(wNov.entries.map(e => e.username)) === JSON.stringify(h[0].entries.map(e => e.username)),
   "same podium as monthly_winners");
ok((await err(() => callAnon("hall_of_fame"))).includes("permission denied"), "anon can't call hall_of_fame");
ok((await err(() => call("acc", "queue_run_reminders"))).includes("permission denied"), "players can't call the reminder job");

console.log("2. three days left");
await realClock();
await db.exec(`delete from push_outbox`);
for (const n of ["gina", "acc", "acc2", "acc3", "idle"]) await sub(n);
await call("acc2", "set_push_settings", true, true, null, "de");
await call("acc3", "set_push_settings", true, false, null, "en");    // invites + challenges off
await setClock("2026-12-20T18:00:00+01:00");
await playRun("acc", { wrongAt: [4, 5, 6], secs: 1 });
await playRun("gina", { wrongAt: [7, 8, 9], secs: 1 });
await setClock("2026-12-28T18:00:00+01:00");                        // 4 days left
ok((await q(`select public.queue_run_reminders() n`))[0].n === 0, "nothing 4 days before the end");
await setClock("2026-12-29T10:00:00+01:00");                        // 3 days left, but morning
ok((await q(`select public.queue_run_reminders() n`))[0].n === 0, "nothing before 17:00");
await setClock("2026-12-29T17:10:00+01:00");
await q(`select public.queue_run_reminders()`);
const [ga, ac, a2, a3, id] = [await outbox("gina"), await outbox("acc"), await outbox("acc2"), await outbox("acc3"), await outbox("idle")];
ok(ac.length === 1 && ac[0].title.startsWith("3 days left") && ac[0].body.includes("#2"),
   `played this month: rank in the push (${ac[0] && ac[0].title} / ${ac[0] && ac[0].body})`);
ok(ga.length === 1 && ga[0].body.includes("#1"), "the guest is ranked like on the board they see");
ok(a2.length === 1 && a2[0].title.startsWith("Noch 3 Tage") && a2[0].body.startsWith("Noch ist Zeit"),
   `played before, not this month: German invitation (${a2[0] && a2[0].body})`);
ok(a3.length === 0, "switched off under invites and challenges: no push");
ok(id.length === 0, "never played the monthly challenge: no push");
await setClock("2026-12-30T17:10:00+01:00");
ok((await q(`select public.queue_run_reminders() n`))[0].n === 0, "at most once per player per month");
await setClock("2027-01-29T17:10:00+01:00");
ok((await q(`select public.queue_run_reminders() n`))[0].n === 3, "next month it comes again");

console.log(failures ? `\n${failures} FAILED` : "\nall checks passed");
process.exit(failures ? 1 : 0);
