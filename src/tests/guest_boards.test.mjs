// 040: guests on the leaderboards (copied setup from friends_live).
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


await setClock("2026-11-16T12:00:00+01:00");
await signUp("gina", true);                         // guest
await signUp("acc", false, "acc@example.org");      // account with a username
await signUp("acc2", false, "acc2@example.org");
await call("acc", "update_profile", "Acc", "acc");
await call("acc2", "update_profile", "Acc Two", "acc_two");

console.log("1. daily");
await playDaily("gina", { cards: 10, secs: 1 });     // fastest and all right: #1
await playDaily("acc", { cards: 10, wrong: [2], secs: 3 });
const dlb = await call("acc", "daily_leaderboard", null);
ok(dlb.entries.length === 2 && dlb.entries[0].username.startsWith("~") && dlb.entries[1].username === "acc",
   `guest is on the daily board, marked with ~ (${dlb.entries.map(e => e.username).join(", ")})`);
const gm = await call("gina", "daily_leaderboard", null);
ok(gm.me.ranked === true && gm.me.rank === 1, "the guest sees their own rank");

console.log("2. monthly challenge");
await playRun("gina", { wrongAt: [9, 10, 11], secs: 1 });   // long run
await playRun("acc", { wrongAt: [2, 3, 4], secs: 1 });
await playRun("acc2", { wrongAt: [4, 5, 6], secs: 1 });
const mb = await call("acc", "monthly_leaderboard", null);
ok(mb.entries.some(e => e.username.startsWith("~")) && mb.players === 3, "the monthly board shows the guest too");
await setClock("2026-12-02T12:00:00+01:00");
const w = await call("acc", "monthly_winners", "2026-11-01");
ok(w.entries.length === 2 && w.entries.every(e => !String(e.username).startsWith("~")) && w.entries[0].rank === 1,
   `winners and badges stay with accounts, ranked among accounts (${JSON.stringify(w.entries.map(e => [e.rank, e.username]))})`);

console.log("3. all time");
const at = await call("acc", "alltime_leaderboard");
ok(at.entries.some(e => e.username.startsWith("~")), "the all-time board shows the guest");

console.log(failures ? `\n${failures} FAILED` : "\nall checks passed");
process.exit(failures ? 1 : 0);
