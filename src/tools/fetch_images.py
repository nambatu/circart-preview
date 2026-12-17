#!/usr/bin/env python3
"""Download card pictures at full quality (run by GitHub Actions, which can reach Wikimedia;
the Claude cloud machine gets HTTP 429 for big files).

    python3 src/tools/fetch_images.py packs   # pack_images.json -> pack-art/<key>.jpg + docs/art/<key>.jpg
    python3 src/tools/fetch_images.py lookup  # src/deck/hires_requests.json "search" -> hires-work/sheets/<id>.jpg
    python3 src/tools/fetch_images.py deck    # src/deck/hires_requests.json "file" -> hires-work/<id>.jpg

Picture rule (notes/picture-quality.md): long side 2000 px, JPEG quality 85, only ever made smaller.

packs: every entry with "max" (pack cards, 2000) is fetched again when pack-art/sizes.json says it
was stored smaller; entries without "max" (story-daily pictures) keep the old rule: fetched once,
1000 px, never again. A Wikimedia Commons file (from "page" or a Commons URL) is looked up with the
imageinfo API, so we get the original or a big rendition instead of the 1280 px thumb in the JSON.

lookup/deck: src/deck/hires_requests.json = [{"id": card id, "search": "words", "files": [...]} or
{"id", "file": "Commons file name"} or {"id", "url"}]. Results land in hires-work/, which the hires-images
Action pushes to the throwaway branch "hires-work-<mode>" (never main), for a person to look at; only the
pictures that pass move to src/deck/image_fixes/ (deck_fixes.IMAGE_FIX).
"""

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request

UA = "CIRCArtPreviewBot/1.0 (art quiz game; https://github.com/nambatu/circart-preview)"
API = "https://commons.wikimedia.org/w/api.php"
STEPS = [960, 1280, 1920, 3840]          # thumbnail widths Wikimedia serves
TARGET = 2000


def commons_name(*refs):
    """'https://commons.wikimedia.org/wiki/File:X.jpg', Special:FilePath/X or upload.wikimedia.org/... -> 'X.jpg'."""
    for ref in refs:
        if not isinstance(ref, str) or not ref:
            continue
        u = urllib.parse.urlsplit(ref)
        path = urllib.parse.unquote(u.path)
        if u.netloc == "commons.wikimedia.org":
            m = re.search(r"/(?:wiki/File:|wiki/Special:FilePath/)(.+)$", path)
            if m:
                return m.group(1).replace("_", " ")
        if u.netloc in ("upload.wikimedia.org", "thumb.wikimedia.org") and "/wikipedia/commons/" in path:
            parts = path.split("/")
            if "thumb" in parts:
                i = parts.index("thumb")
                if len(parts) > i + 3:
                    return parts[i + 3].replace("_", " ")
            elif len(parts) >= 2:
                return parts[-1].replace("_", " ")
    return None


def api(params):
    q = urllib.parse.urlencode(dict(params, format="json", formatversion=2))
    req = urllib.request.Request(API + "?" + q, headers={"User-Agent": UA})
    for i in range(6):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                d = json.load(r)
            if "error" not in d:
                return d
            print("  api error:", str(d["error"])[:160])      # e.g. ratelimited: wait and try again
        except Exception as e:                                  # noqa: BLE001
            print("  api retry:", repr(e)[:120])
        time.sleep(15 * (i + 1))
    return {}


def commons_url(name, target):
    """Best download URL for a Commons file: the original if it is small enough, else a big rendition."""
    r = api(dict(action="query", titles="File:" + name, prop="imageinfo", iiprop="url|size|mime"))
    pages = r.get("query", {}).get("pages", [])
    ii = (pages[0].get("imageinfo") or [{}])[0] if pages else {}
    w, h, url = ii.get("width") or 0, ii.get("height") or 0, ii.get("url")
    if not url or not w or not h:
        return None, 0
    long_side = max(w, h)
    small_enough = long_side <= 4200 and (ii.get("mime") in ("image/jpeg", "image/png")) and (ii.get("size") or 0) < 30e6
    if small_enough or long_side <= target:
        return url, long_side
    need = target * w / long_side                     # rendition width that gives the target long side
    width = next((s for s in STEPS if s >= need and s < w), None)
    if not width:
        return url, long_side
    r = api(dict(action="query", titles="File:" + name, prop="imageinfo", iiprop="url", iiurlwidth=width))
    pages = r.get("query", {}).get("pages", [])
    ii2 = (pages[0].get("imageinfo") or [{}])[0] if pages else {}
    return ii2.get("thumburl") or url, long_side


def curl(url, out):
    return subprocess.run([
        "curl", "--fail", "--show-error", "--silent", "--location",
        "--proto", "=https", "--proto-redir", "=https", "--tlsv1.2",
        "--max-time", "120", "--connect-timeout", "15", "--retry", "3", "--retry-delay", "5",
        "-A", UA, "-o", out, url,
    ]).returncode == 0


def fetch(urls, page, max_edge, dst, quality):
    """Download the first URL that works and save it as a JPEG with the given long side. Returns the size or None."""
    from PIL import Image, ImageOps
    Image.MAX_IMAGE_PIXELS = 400_000_000
    tries = []
    name = commons_name(page, *urls)
    if name and max_edge >= TARGET:
        u, _ = commons_url(name, max_edge)
        if u:
            tries.append(u)
    tries += [u for u in urls if isinstance(u, str) and u.startswith("https://")]
    fd, tmp = tempfile.mkstemp(prefix="img-")
    os.close(fd)
    try:
        for url in tries:
            if not curl(url, tmp):
                time.sleep(2)
                continue
            try:
                with Image.open(tmp) as raw:
                    im = ImageOps.exif_transpose(raw).convert("RGB")
                    im.thumbnail((max_edge, max_edge), Image.LANCZOS)
                    im.save(dst, "JPEG", quality=quality, optimize=True, progressive=True)
                    return im.size
            except Exception as e:                              # noqa: BLE001
                print("  convert failed:", url, e)
        return None
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def packs():
    items = json.load(open("pack_images.json", encoding="utf-8"))
    os.makedirs("pack-art", exist_ok=True); os.makedirs("docs/art", exist_ok=True)
    sizes_file = "pack-art/sizes.json"
    sizes = json.load(open(sizes_file)) if os.path.exists(sizes_file) else {}
    ok = fail = 0
    for it in items:
        key, urls = it.get("key"), it.get("urls") or [it.get("url")]
        if not re.fullmatch(r"[a-z0-9_-]+", key or ""):
            print("SKIP invalid key", repr(key)); fail += 1; continue
        want = int(it.get("max") or 1000)
        dst = f"pack-art/{key}.jpg"
        source = it.get("page") or (urls[0] if urls else "")
        done = sizes.get(key, 1000)                  # old entries: just the size; new: {"max", "src"}
        if os.path.exists(dst) and (done >= want if isinstance(done, int)
                                    else done.get("max", 0) >= want and done.get("src") == source):
            continue
        if not any(urls):
            continue
        got = fetch(urls, it.get("page"), want, dst + ".new", 85 if want >= TARGET else 82)
        if not got:
            print("FAILED", key, urls); fail += 1
            if os.path.exists(dst + ".new"):
                os.unlink(dst + ".new")
            continue
        os.replace(dst + ".new", dst)
        shutil.copy2(dst, f"docs/art/{key}.jpg")
        if want > 1000:
            sizes[key] = {"max": want, "src": source}     # a new source (pack JSON edited) is fetched again
        print(f"  {key} {got[0]}x{got[1]}")
        ok += 1
        time.sleep(1)                                           # be polite to Wikimedia
    with open(sizes_file, "w") as fh:
        json.dump(dict(sorted(sizes.items())), fh, indent=0, ensure_ascii=False)
    print(f"downloaded {ok}, failed {fail}")


def deck(out="hires-work"):
    """Requests with "file" (or "url") -> <out>/<id>.jpg at 2000 px + <out>/report.json."""
    reqs = json.load(open("src/deck/hires_requests.json", encoding="utf-8"))
    os.makedirs(out, exist_ok=True)
    report = {}
    for r in reqs:
        cid = r.get("id", "")
        if not re.fullmatch(r"[a-z0-9-]+", cid) or not (r.get("file") or r.get("url")):
            continue
        urls = [r["url"]] if r.get("url", "").startswith("https://") else []
        page = ("https://commons.wikimedia.org/wiki/File:" + r["file"]) if r.get("file") else None
        got = fetch(urls, page, TARGET, f"{out}/{cid}.jpg", 85)
        report[cid] = {"file": r.get("file") or r.get("url"), "size": list(got) if got else None}
        print(cid, got or "FAILED")
        time.sleep(1)
    with open(f"{out}/report.json", "w") as fh:
        json.dump(report, fh, indent=1, ensure_ascii=False)


def lookup(out="hires-work"):
    """Requests with "search" (and optional "files" to try first): finds Commons candidates and draws one
    contact sheet per card, <out>/sheets/<id>.jpg: the current deck picture (0) next to the candidates
    (1, 2, ...) with their full size, plus <out>/candidates.json. For a person to pick from."""
    from PIL import Image, ImageDraw
    sys.path.insert(0, "src/deck")
    import card_keys
    deck_cards = {c["id"]: c for c in json.load(open("docs/artline.json", encoding="utf-8")) if c.get("id")}
    reqs = json.load(open("src/deck/hires_requests.json", encoding="utf-8"))
    os.makedirs(f"{out}/sheets", exist_ok=True)
    found = {}
    for r in reqs:
        cid = r.get("id", "")
        if not re.fullmatch(r"[a-z0-9-]+", cid) or not (r.get("search") or r.get("files")):
            continue
        titles = ["File:" + f for f in r.get("files") or []]
        if r.get("search"):
            d = api(dict(action="query", list="search", srnamespace=6, srsearch=r["search"] + " filetype:bitmap", srlimit=8))
            titles += [x["title"] for x in d.get("query", {}).get("search", []) if x["title"] not in titles]
        cands = []
        if titles:
            d = api(dict(action="query", titles="|".join(titles[:10]), prop="imageinfo", iiprop="size|url", iiurlwidth=330))
            by = {p["title"]: p for p in d.get("query", {}).get("pages", []) if p.get("imageinfo")}
            for t in titles[:10]:
                t = next((k for k in by if k.replace("_", " ") == t.replace("_", " ")), None)
                if t:
                    ii = by[t]["imageinfo"][0]
                    cands.append({"file": t[5:], "w": ii["width"], "h": ii["height"], "thumb": ii.get("thumburl")})
        found[cid] = cands
        cell, pics = 330, []
        if cid in deck_cards:
            cur = "docs/images/" + (card_keys.image_name(deck_cards[cid]) or "")
        else:                                                   # a pack card: its picture in pack-art/
            cur = "pack-art/" + json.load(open("card_keys.json", encoding="utf-8")).get(cid, "x") + ".jpg"
        try:
            pics.append(("0 now", Image.open(cur).convert("RGB")))
        except Exception:                                       # noqa: BLE001
            pics.append(("0 now (missing)", Image.new("RGB", (10, 10), "grey")))
        fd, tmp = tempfile.mkstemp(); os.close(fd)
        for i, c in enumerate(cands, 1):
            ok = c["thumb"] and curl(c["thumb"], tmp)
            try:
                im = Image.open(tmp).convert("RGB") if ok else Image.new("RGB", (10, 10), "grey")
            except Exception:                                   # noqa: BLE001
                im = Image.new("RGB", (10, 10), "grey")
            pics.append((f"{i} {max(c['w'], c['h'])}px {c['file'][:40]}", im))
            time.sleep(0.5)
        os.unlink(tmp)
        cols = 4
        rows = (len(pics) + cols - 1) // cols
        sheet = Image.new("RGB", (cols * cell, rows * (cell + 30)), "white")
        dr = ImageDraw.Draw(sheet)
        for i, (label, im) in enumerate(pics):
            im.thumbnail((cell - 8, cell - 8))
            x, y = (i % cols) * cell, (i // cols) * (cell + 30)
            sheet.paste(im, (x + 4, y + 4))
            dr.text((x + 4, y + cell + 2), label[:52], fill="black")
        sheet.save(f"{out}/sheets/{cid}.jpg", quality=80)
        print(cid, len(cands), "candidates")
        time.sleep(4)
    with open(f"{out}/candidates.json", "w") as fh:
        json.dump(found, fh, indent=1, ensure_ascii=False)


if __name__ == "__main__":
    {"packs": packs, "deck": deck, "lookup": lookup}[sys.argv[1]]()
