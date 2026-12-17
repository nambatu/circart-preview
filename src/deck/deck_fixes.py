"""Corrections to the base deck (artline.json comes from the game repo, which we never edit).
build_preview.py applies them to the copy in docs/. For the real game, apply the same
function when staging (see notes/roadmap.md, task 37).

STYLE_NONE: cards whose style could not be confirmed by two sources (Wikidata P135 +
Wikipedia, checked 10 Nov 2026, see movement-review.md). They get no style: the info page
shows no style and no style question is offered."""

import json
from pathlib import Path

STYLE_NONE = [
    "1728-jean-simeon-chardin-the-ray",
    "1768-joseph-wright-of-derby-an-experiment-on-a-bird-in-the-a",
    "1917-amedeo-modigliani-reclining-nude",
    "1922-paul-klee-senecio",
    "1964-fernando-botero-pope-leo-x-after-raphael",
    "1944-francis-bacon-three-studies-for-figures-at-the",
    "1953-francis-bacon-study-after-velazquez-s-portrait",
    "1735-william-hogarth-a-rakes-progress-viii",
    "1743-william-hogarth-marriage-a-la-mode-ii",
    "1939-frida-kahlo-the-two-fridas",
    "1940-frida-kahlo-self-portrait-with-thorn-necklac",
    "1948-m-c-escher-drawing-hands",
    "1953-m-c-escher-relativity",
    "1930-elias-garcia-martinez-ecce-homo-borja",
    # artists N-Z (37b, 13 Nov 2026, see movement-review-nz.md)
    "1871-james-mcneill-whistler-arrangement-in-grey-and-black-no",
    "1884-john-singer-sargent-portrait-of-madame-x",
    "1948-andrew-wyeth-christina-s-world",
]

# Wrong or unclear descriptions reported by players and checked (20 Nov 2026).
# "This Is Fine": the card image shows the whole six-panel strip, the old text talked about two panels.
TRIVIA_FIX = {
    # FB #6 (30 Nov 2026): say which version the picture shows
    "1944-francis-bacon-three-studies-for-figures-at-the": "Shown in London in April 1945, in the same weeks the first photographs from Belsen and Buchenwald were appearing in British newspapers, and viewers reportedly left the room. Bacon later said the exhibition made his name and that he had destroyed nearly all his earlier work. The figures are based on the Furies. He painted on the unprimed reverse of the canvas, which meant the paint could never be corrected once applied. Forty-four years later, in 1988, Bacon painted a larger second version of the triptych with a blood-red background, which also belongs to the Tate. This card shows the 1944 original in orange.",
    "2013-kc-green-this-is-fine": (
        "The strip has six panels: a dog in a hat sits in a burning room with a coffee cup and says "
        "everything is fine. The meme usually shows only the first two, and what it cuts off is the rest "
        "of the strip, in which the dog's face melts and it dies. Green has been openly uneasy about the "
        "crop, partly because the ending is the point and partly because the image gets used by exactly "
        "the institutions it satirises, including a US political party account during the 2016 election, "
        "which prompted him to say publicly that they should stop. He later drew a sequel in which the dog "
        "gets up and puts the fire out. Nobody shares that one."),
}

# German trivia for the base deck (task 21): card id -> text, in trivia_de.json next to this file.
# The app shows it when the player picks German; it finds the German text by the English one,
# because several server answers send the trivia without the card id.
_DE_FILE = Path(__file__).with_name("trivia_de.json")
TRIVIA_DE = json.loads(_DE_FILE.read_text(encoding="utf-8")) if _DE_FILE.exists() else {}


# Replacement pictures for the base deck: card id -> (file in image_fixes/, version).
# The version goes into the image links so phones load the new picture instead of a cached one.
# Bacon 1944 (FB #6, 30 Nov 2026): the game showed the 1988 "Second Version of Triptych 1944"
# (deep red); replaced with the 1944 original (orange), low-res copy from English Wikipedia.
# Picture rule (17 Dec 2026, notes/picture-quality.md): better pictures (2000 px) for the cards whose
# deck picture was under 1600 px are listed in image_fixes/fixes.json (card id -> [file, version, source]).
IMAGE_FIX = {
    "1944-francis-bacon-three-studies-for-figures-at-the": ("1944-francis-bacon-three-studies-for-figures-at-the.jpg", "20261130"),
}
_FIX_FILE = Path(__file__).with_name("image_fixes") / "fixes.json"
if _FIX_FILE.exists():
    for _id, _v in json.loads(_FIX_FILE.read_text(encoding="utf-8")).items():
        if not _id.startswith("_"):
            IMAGE_FIX[_id] = (_v[0], _v[1])


def copy_fixed_images(cards, images_dir):
    """Copy the replacement pictures over the deck's images (call after apply()). Returns the count."""
    import shutil
    n = 0
    for c in cards:
        fix = IMAGE_FIX.get(c.get("id"))
        if not fix:
            continue
        name = (c.get("image_local") or "").replace("\\", "/").split("/")[-1].split("?")[0]
        src = Path(__file__).with_name("image_fixes") / fix[0]
        if name and src.exists():
            shutil.copy2(src, Path(images_dir) / name)
            n += 1
    return n


def apply(cards, fix_text=lambda s: s):
    """Returns how many cards were changed. Also repairs broken characters in names (AbramoviÄ‡)."""
    n = 0
    for c in cards:
        if c.get("id") in STYLE_NONE and c.get("movement"):
            c["movement"] = None
            n += 1
        if c.get("id") in TRIVIA_FIX:
            c["trivia"] = TRIVIA_FIX[c["id"]]
        if isinstance(c.get("trivia"), str):
            c["trivia"] = fix_text(c["trivia"])        # same text the server gets from sync_deck
        if c.get("id") in IMAGE_FIX and c.get("image_local"):
            c["image_local"] = c["image_local"].split("?")[0] + "?t=" + IMAGE_FIX[c["id"]][1]
        if c.get("id") in TRIVIA_DE:
            c["trivia_de"] = TRIVIA_DE[c["id"]]
        for f in ("artist", "title"):
            if isinstance(c.get(f), str):
                c[f] = fix_text(c[f])
    return n
