#!/usr/bin/env python3
"""Picture rule check (notes/picture-quality.md): every in-game card picture (base deck + card packs,
not story-daily pictures) should have a long side of 2000 px and must have at least 1600 px, unless
the card is on the exception list src/deck/picture_exceptions.json (copyrighted modern works where no
larger copy may be used), with the reason.

    python3 src/tools/check_pictures.py [--all]

Lists every card under 1600 px (--all: also those under 2000 px). Exit code 1 if a card is under the
minimum and not on the exception list. A pack picture that isn't downloaded yet, or not yet at 2000 px
(no entry in pack-art/sizes.json), is only a warning: the pack-images Action fetches it after the push."""

import json
import sys
from pathlib import Path

from PIL import Image

MIN_EDGE, TARGET = 1600, 2000
REPO = Path(__file__).resolve().parents[2]
SRC = REPO / "src"
sys.path.insert(0, str(SRC / "deck"))
import card_keys        # noqa: E402
import deck_fixes       # noqa: E402


def edge(path):
    try:
        with Image.open(path) as im:
            return max(im.size)
    except (OSError, ValueError):
        return None


def main():
    show_all = "--all" in sys.argv
    exceptions = json.loads((SRC / "deck" / "picture_exceptions.json").read_text(encoding="utf-8"))
    # "_pending": cards still being worked on (a task in notes/roadmap.md): shown as PENDING, not failed
    pending = {k: v for k, v in (exceptions.get("_pending") or {}).items() if not k.startswith("_")}
    exceptions = {k: v for k, v in exceptions.items() if not k.startswith("_")}
    rows, missing, waiting = [], [], []

    # base deck: the replacement in image_fixes/ if there is one, else the deck's picture in docs/images/
    deck = [c for c in json.loads((REPO / "docs" / "artline.json").read_text(encoding="utf-8")) if c.get("id")]
    for c in deck:
        fix = deck_fixes.IMAGE_FIX.get(c["id"])
        path = (SRC / "deck" / "image_fixes" / fix[0]) if fix else (REPO / "docs" / "images" / card_keys.image_name(c))
        e = edge(path)
        (missing.append(("deck", c["id"])) if e is None else rows.append(("deck", c["id"], e)))

    # card packs: pack-art/<key>.jpg (keys from card_keys.json, same ids as build_preview.build_packs)
    sys.path.insert(0, str(SRC / "preview"))
    import build_preview                                  # noqa: E402  (same card ids as the build)
    keys = json.loads((REPO / "card_keys.json").read_text(encoding="utf-8"))
    # a pack card not in sizes.json hasn't been fetched at 2000 px yet (new or changed source): the pack-images
    # Action does that after the push, so until then it is only a warning, like a missing picture
    sizes_file = REPO / "pack-art" / "sizes.json"
    fetched = json.loads(sizes_file.read_text(encoding="utf-8")) if sizes_file.exists() else {}
    for f in sorted((SRC / "packs").glob("*.json")):
        data = json.loads(f.read_text(encoding="utf-8"))
        for c in data["cards"]:
            cid = f"{c['year']}-{build_preview.slug(c['artist'])}-{build_preview.slug(c['title'])}"
            key = keys.get(cid)
            e = edge(REPO / "pack-art" / f"{key}.jpg") if key else None
            if e is not None and e < MIN_EDGE and key not in fetched:
                waiting.append((data["pack"]["id"], cid, e))
            elif e is None:
                missing.append((data["pack"]["id"], cid))
            else:
                rows.append((data["pack"]["id"], cid, e))

    below = sorted((r for r in rows if r[2] < (TARGET if show_all else MIN_EDGE)), key=lambda r: r[2])
    bad = [r for r in below if r[2] < MIN_EDGE and r[1] not in exceptions and r[1] not in pending]
    n_exc = sum(1 for r in below if r[2] < MIN_EDGE and r[1] in exceptions)
    for where, cid, e in below:
        mark = ("ok (exception)" if cid in exceptions else "PENDING (roadmap task 70b)" if cid in pending
                else "FAIL" if e < MIN_EDGE else "below target")
        print(f"  {e:5d} px  {where:16s} {cid}  {mark}")
    for where, cid in missing:
        print(f"  WARN no picture yet: {where} {cid}")
    for where, cid, e in waiting:
        print(f"  WARN {e} px, the pack-images Action fetches the 2000 px picture after the push: {where} {cid}")
    stale = sorted((set(exceptions) | set(pending)) - {r[1] for r in rows if r[2] < MIN_EDGE} - {m[1] for m in missing})
    for cid in stale:
        print(f"  note: {cid} is on the exception list but no longer needs it")
    at_target = sum(1 for r in rows if r[2] >= TARGET)
    print(f"pictures: {len(rows)} checked, {at_target} at 2000 px, {sum(1 for r in rows if r[2] < MIN_EDGE)} under "
          f"{MIN_EDGE} px ({n_exc} on the exception list, {len(pending)} pending), {len(missing)} missing, "
          f"{len(waiting)} waiting for the pack-images Action")
    if bad:
        print(f"FAILED: {len(bad)} card pictures under {MIN_EDGE} px and not on src/deck/picture_exceptions.json")
        return 1
    print("all checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
