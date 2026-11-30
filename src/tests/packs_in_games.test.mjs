// 042: the host adds unlocked card packs to a game with friends (task 69).
// Usage: node packs_in_games.test.mjs <migrations dir> <deck.sql>
import { PGlite } from "@electric-sql/pglite";
import fs from "fs";

const [DIR, DECK] = process.argv.slice(2);
const db = new PGlite();
let failures = 0;
const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) failures++; };

await db.exec(`
  create role anon; create role authenticated;
  grant usage on schema public to anon, authenticated;
  create schema auth; grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text,
    is_anonymous boolean default false, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;`);
for (const f of fs.readdirSync(DIR).filter(f => /^0\d\d_.*\.sql$/.test(f)).sort())
  await db.exec(fs.readFileSync(`${DIR}/${f}`, "utf8"));
await db.exec(fs.readFileSync(DECK, "utf8"));

let clock;
const setClock = async iso => { clock = new Date(iso).getTime(); await db.exec(`set circart.test_now = '${new Date(clock).toISOString()}'`); };
const advance = s => setClock(new Date(clock + s * 1000).toISOString());
const users = {};
const signUp = async (n, email = null) =>
  users[n] = (await db.query(`insert into auth.users (is_anonymous, email) values (false, $1) returning id`, [email])).rows[0].id;
async function as(who, sql, params = []) {
  await db.exec(`reset role; set request.jwt.claim.sub = '${users[who]}'; set role authenticated;`);
  try { return (await db.query(sql, params)).rows; } finally { await db.exec("reset role"); }
}
const call = async (who, fn, ...args) => {
  const ph = args.map((_, i) => `$${i + 1}`).join(",");
  return Object.values((await as(who, `select public.${fn}(${ph}) r`, args))[0])[0];
};
const err = async f => { try { await f(); return ""; } catch (e) { return e.message; } };
const q1 = async (sql, p = []) => (await db.query(sql, p)).rows[0];
const status = async id => (await q1(`select status, current_turn, turn_closed_at from games where id = $1`, [id]));

await setClock("2026-11-30T10:00:00+01:00");
for (const n of ["ana", "ben", "cy"]) await signUp(n, n + "@example.org");
// a small pack stored the way the build loads it: inactive cards with pack_id
const PACK = "baroque-masters", PACK2 = "german-artists";
for (let i = 0; i < 12; i++)
  await db.query(`insert into cards (id, source_id, title, artist, year, tier, pack_id, active)
                  values ($1, $2, $3, $4, $5, 2, $6, false)`,
    [`pkt${String(i).padStart(7, "0")}`, `pack:${PACK}:t${i}`, `Pack work ${i}`, `Pack painter ${i}`, 1600 + i * 7, PACK]);
await db.query(`insert into player_packs (player_id, pack_id) values ($1, $2)`, [users.ana, PACK]);
const packCards = async gid => (await q1(`select count(*)::int n from game_cards gc join cards c on c.id = gc.card_id
                                         where gc.game_id = $1 and c.pack_id is not null`, [gid])).n;

console.log("1. only the host, only unlocked packs, only in the lobby");
const g = await call("ana", "create_game", "async", 30, 3, "Ana");
await call("ben", "join_game", g.code, "Ben");
ok((await err(() => call("ben", "set_game_packs", g.id, [PACK]))).includes("not_host"), "a player who isn't the host can't add packs");
ok((await err(() => call("ana", "set_game_packs", g.id, [PACK2]))).includes("pack_locked"), "the host can't add a pack they haven't unlocked");
ok((await err(() => call("cy", "set_game_packs", g.id, [PACK]))).includes("game_not_found"), "someone outside the game can't touch it");
const res = await call("ana", "set_game_packs", g.id, [PACK, PACK]);
ok(Array.isArray(res) && res.length === 1 && res[0].id === PACK, "the host adds an unlocked pack (duplicates collapse)");
const opts = await call("ben", "game_options", g.id);
ok(opts.packs.length === 1 && opts.packs[0].id === PACK && "title_de" in opts.packs[0], "everyone in the game sees the pack in game_options");

console.log("2. the deal mixes the pack into the base deck");
await call("ana", "start_game", g.id);
const n = await packCards(g.id);
ok(n > 0 && n < 31, `pack cards are dealt next to base cards (${n} of 31)`);
ok((await err(() => call("ana", "set_game_packs", g.id, []))).includes("game_started"), "packs can't change once the game has started");
const card = await call("ana", "next_card", g.id);
ok(card && card.position === 1, "the game plays normally");

console.log("3. no packs, removing packs, other modes");
const g2 = await call("ana", "create_game", "async", 30, 3, "Ana");
await call("ana", "set_game_packs", g2.id, [PACK]);
ok((await call("ana", "set_game_packs", g2.id, [])).length === 0, "the host can take the packs out again");
await call("ana", "start_game", g2.id);
ok((await packCards(g2.id)) === 0, "a game without packs deals only base cards");
const d = await call("ben", "play_daily");
ok((await packCards(d.id)) === 0, "the daily stays base deck only");

console.log(failures ? `\n${failures} FAILED` : "\nall checks passed");
process.exit(failures ? 1 : 0);
