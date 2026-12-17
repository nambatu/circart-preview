# Picture quality rule (Admin, 17 Dec 2026)

Players zoom into the cards, so every in-game card picture must be sharp.

## The rule
- **Applies to** every in-game card picture: the base deck and the card packs. Story-daily pictures (`src/dailies/`, `supabase/dailies.sql`) are not part of it; they belong to the story-daily task.
- **Target:** long side 2000 px, JPEG quality about 85. Pictures are only ever made smaller, never blown up.
- **Minimum:** long side 1600 px.
- **Exceptions:** only copyrighted modern works where no larger copy may be used (for example Bacon, Lichtenstein, Magritte, Cattelan, Kahlo, Warhol). They use the best legally available version and are listed with the reason in `src/deck/picture_exceptions.json`. When a copyright ends (1 January, 70 years after the artist's death; e.g. Pollock on 1 Jan 2027, Brâncuși on 1 Jan 2028), find a 2000 px picture and take the card off the list.
- **Check:** `src/tools/check_pictures.py` (run by `src/tools/test_all.sh`) lists every card under 1600 px and fails for any that is not on the exception list. `--all` also lists the cards between 1600 and 2000 px.

## Where the pictures come from
- **Base deck:** Admin's game repo (`nambatu/circart`, read-only for us) has them in `docs/images/`, already shrunk by its build. Better pictures go into `src/deck/image_fixes/` and are listed in `src/deck/image_fixes/fixes.json` (card id → [file, version, source]); `deck_fixes.IMAGE_FIX` reads it, and `build_preview.py`, `build_deploy.py` and `stage.py` copy them over the deck's pictures. The version goes into `image_local` and the server's `image_url`, so phones load the new picture.
- **Card packs:** the `pack-images` Action (`src/preview/pack-images.yml` → `src/tools/fetch_images.py packs`) downloads them from Wikimedia Commons at 2000 px into `pack-art/<key>.jpg`. Pack entries in `pack_images.json` carry `"max": 2000`; `pack-art/sizes.json` remembers which pictures are already at that size, so a smaller one is fetched again on the next run. Story pictures in the same file have no `"max"` and keep the old behaviour (1000 px, fetched once).
- `src/deck/build_deploy.py` (the real game's build) uses `MAX_EDGE = 2000`, `QUALITY = 85`.

## How to replace a base-deck picture
1. Find the work on Wikimedia Commons (Wikidata's "image" of the work is a good start). It must be the **same work and the whole work**: no detail, no frame or room around it, no other version, no watermark, no white border.
2. Add `{"id": "<card id>", "file": "<Commons file name>"}` to `src/deck/hires_requests.json` and push. The `hires-images` Action (`src/preview/hires-images.yml`) downloads it at 2000 px into `hires-incoming/<card id>.jpg`. (The Claude cloud machine gets HTTP 429 from Wikimedia for big files; GitHub Actions don't.)
3. `git pull` and **look at every picture** next to the old one.
4. Move the good ones to `src/deck/image_fixes/<card id>.jpg`, add them to `fixes.json` with today's date as the version, delete the rest from `hires-incoming/`.
5. `check_pictures.py`, tests, deploy.
