// 044: likes and the Favourites gallery (copied setup from friends_live).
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


await setClock("2026-12-17T12:00:00+01:00");
await signUp("ana", false, "ana@example.org");
await signUp("eve", false, "eve@example.org");
const g = await call("ana", "play_daily");
const c1 = await call("ana", "next_card", g.id);
const real = await q1(`select cd.source_id, cd.image_url from game_cards gc join cards cd on cd.id = gc.card_id where gc.game_id = $1 and gc.position = $2`, [g.id, c1.position]);

let r = await call("ana", "like_card", null, { game: g.id, position: c1.position }, true);
ok(r.source_id === real.source_id && r.liked === true, "like a card in the daily by game + position");
let mine = await call("ana", "my_likes");
ok(mine.length === 1 && mine[0].source_id === real.source_id && mine[0].title && mine[0].image_url, "Favourites lists it with title and picture");
await call("ana", "like_card", null, { game: g.id, position: c1.position }, true);
ok((await call("ana", "my_likes")).length === 1, "liking twice keeps one like");

ok((await err(() => call("eve", "like_card", null, { game: g.id, position: c1.position }, true))).includes("card_not_found"),
   "someone not in that game can't use its cards");
const art = real.image_url.split("?")[0].split("/").slice(-2).join("/");
r = await call("eve", "like_card", null, { image: art }, true);
ok(r.source_id === real.source_id, "like from the enlarged picture (art/<key>.jpg)");
const other = (await q1(`select source_id from cards where active and source_id <> $1 limit 1`, [real.source_id])).source_id;
await call("eve", "like_card", other, {}, true);
ok((await call("eve", "my_likes")).length === 2, "like by card id");
await call("eve", "like_card", other, {}, false);
ok((await call("eve", "my_likes")).length === 1, "unlike removes it");
ok((await call("ana", "my_likes")).length === 1, "everyone only sees their own likes");

const ex = await call("ana", "export_my_data");
ok(Array.isArray(ex.card_likes) && ex.card_likes.length === 1 && Array.isArray(ex.game_reactions), "likes are in Download my data (and the older parts still are)");
const rights = await q1(`select has_function_privilege('anon', 'public.like_card(text,jsonb,boolean)', 'execute') a,
                                has_function_privilege('authenticated', 'public._resolve_card(uuid,text,jsonb)', 'execute') b`);
ok(!rights.a && !rights.b, "rights: no anon access, helper not callable");

console.log(failures ? `\n${failures} FAILED` : "\nall checks passed");
process.exit(failures ? 1 : 0);
