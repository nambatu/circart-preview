// 038: "unknown" sometimes shows up as a wrong artist answer.
// Usage: node unknown_artist.test.mjs <migrations dir> <deck.sql>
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

const opts = async where => (await db.query(`select public._artist_options(c) o, c.artist from cards c where ${where} limit 1`)).rows[0];
const runs = async (where, n = 120) => { const out = []; for (let i = 0; i < n; i++) out.push(await opts(where)); return out; };

const old = await runs(`active and year between 1400 and 1499 and artist not ilike 'unknown%'`);
const withUnknown = old.filter(r => r.o.some(x => /^unknown/i.test(x)));
ok(old.every(r => r.o.length === 4 && new Set(r.o).size === 4 && r.o.includes(r.artist)), "always 4 different answers including the right one");
ok(withUnknown.length > 15 && withUnknown.length < 80, `a 15th-century card gets an 'unknown' wrong answer sometimes (${withUnknown.length} of 120)`);
ok(withUnknown.every(r => r.o.includes("Unknown master")), "it fits the period: 'Unknown master' before 1500");
const modern = await runs(`active and year > 1800`, 60);
ok(modern.every(r => !r.o.some(x => /^unknown/i.test(x))), "never for works after 1700");
await db.exec(`insert into cards (id, source_id, title, artist, year, tier, active)
               select 'zz-unknown', 'zz-unknown', 'Test', 'Unknown master', 1420, 2, false`);
const unk = await runs(`id = 'zz-unknown'`, 40);
ok(unk.every(r => r.o.filter(x => /^unknown/i.test(x)).length === 1), "a card by an unknown artist keeps three named wrong answers");
console.log(failures ? `\n${failures} FAILED` : "\nall checks passed");
process.exit(failures ? 1 : 0);
