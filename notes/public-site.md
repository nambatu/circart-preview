# The preview is the public site (since 30 Nov 2026)

Admin moved the preview to **https://circart.langschwerts.de** (task 65). It keeps the
same Supabase project (`rzptvdlejmdeaanhbbtd`). Admin's original offline game in
nambatu/circart used that domain before and no longer does.

## How it works now
- `src/preview/preview.json` → `site` is the domain. `build_preview.py` writes
  `docs/CNAME` from it, and `deploy_preview.sh` checks it again after every build, so a
  deploy never wipes the domain. A github.io `site` gets no CNAME.
- `publish_story.py` takes the site from `preview.json` unless `--site` is given.
- Migration `039_site_domain.sql` moved stored links (card pictures, push settings) to the
  new domain. The CSP allows pictures only from the site itself (`img-src 'self'`).
- Email templates in `src/email/` point at the new domain.
- Guests from the old github.io address start fresh (their sign-in lived in that
  address's browser storage). Admin chose that. Email accounts sign in again; devices
  turn notifications on again.

## What is now different for "ship it" (not changed yet, decide before shipping)
The ship workflow (`src/ship/SHIP.md`, `stage.py`, `build_deploy.py`) still assumes a
separate real game: Admin's repo nambatu/circart with its own production database, at
its own domain, while the preview lives on github.io. With the preview on the public
domain:
- **Target domain:** the real game's planned domain is the one the preview uses now.
  Shipping to nambatu/circart means moving the domain back (Pages settings in both repos),
  or choosing a new domain for one of them.
- **Guards that no longer catch the preview:** `stage.py` (`PREVIEW_SITE`, line ~37,
  and the CNAME check at line ~316) and `build_deploy.py` (`PREVIEW_SITE_MARKERS`) look
  for `nambatu.github.io/circart-preview` / `circart-preview`. The preview's real address
  is now the custom domain, so a staged build pointing at it would pass these checks.
  The Supabase project check (`rzptvdlejmdeaanhbbtd`) still works and is the guard that
  matters.
- **`packs.sql` rewriting:** `stage.py` replaces `PREVIEW_SITE` in `packs.sql`; built
  packs now contain the custom domain, so that replacement does nothing. Harmless if the
  production site uses the same domain, wrong if it doesn't.
- **Players and data:** real players now play on the preview database. Moving to a
  separate production database later would leave their accounts, games and leaderboards
  behind unless they are migrated. The simpler path may be to treat the preview project
  as production (Pro plan, backups, DPA) and retire the "ship it" split. Admin's call.
