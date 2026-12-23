"""Makes the font files of the PDF exports, in src/assets/fonts, and puts their
licence in public/fonts.

jsPDF embeds static TrueType files. The site has Atkinson Hyperlegible Next as
variable web fonts, cut in two by alphabet, so this takes one weight out of
them, joins the two halves and keeps the characters listed below.

From the root of the repository, after npm install:

    pip install "fonttools==4.62.1" brotli
    python3 scripts/pdf-fonts/make.py
"""

import shutil
import tempfile
from pathlib import Path

from fontTools.merge import Merger, Options as MergeOptions
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parents[2]
PACKAGE = ROOT / "node_modules/@fontsource-variable/atkinson-hyperlegible-next"
OUT = ROOT / "src/assets/fonts"
# Copied into every build, so that the licence is published with the fonts.
PUBLISHED = ROOT / "public/fonts/OFL.txt"

STYLES = [
    ("Regular", "normal", 400),
    ("Bold", "normal", 700),
    ("Italic", "italic", 400),
]

# What the exports print, as far as the web fonts have it. lib/pdf-text.ts
# writes the rest in other characters.
WANTED = [
    *range(0x20, 0x7F),
    *range(0xA0, 0x180),  # Latin-1 Supplement and Latin Extended-A
    0x192, 0x2C6, 0x2DC,
    *range(0x2010, 0x2050),  # general punctuation
    0x20AC, 0x2122,
    *range(0x2190, 0x2200),  # arrows
    0x2212, 0x2248, 0x2260, 0x2264, 0x2265, 0x3BC, 0x3C3,
]


LICENCE = (
    "This Font Software is licensed under the SIL Open Font License, Version 1.1. "
    "This license is available with a FAQ at: https://openfontlicense.org"
)


def tabular_digits(font):
    """Digits of one width as the usual ones, so that columns of numbers line up."""
    gsub = font["GSUB"].table
    lookups = {
        index
        for record in gsub.FeatureList.FeatureRecord
        if record.FeatureTag == "tnum"
        for index in record.Feature.LookupListIndex
    }
    swap = {}
    for index in lookups:
        for sub in gsub.LookupList.Lookup[index].SubTable:
            swap.update(getattr(sub, "ExtSubTable", sub).mapping)
    for table in font["cmap"].tables:
        table.cmap = {code: swap.get(name, name) for code, name in table.cmap.items()}


def half(subset, style, weight, folder):
    font = TTFont(PACKAGE / f"files/atkinson-hyperlegible-next-{subset}-wght-{style}.woff2")
    font.flavor = None
    font = instancer.instantiateVariableFont(font, {"wght": weight})
    if subset == "latin":
        tabular_digits(font)
    for table in ("GSUB", "GPOS", "GDEF", "STAT"):
        if table in font:
            del font[table]
    path = folder / f"{subset}.ttf"
    font.save(path)
    return str(path)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, style, weight in STYLES:
        with tempfile.TemporaryDirectory() as folder:
            halves = [half(s, style, weight, Path(folder)) for s in ("latin", "latin-ext")]
            font = Merger(options=MergeOptions(drop_tables=["DSIG"])).merge(halves)

        options = Options()
        options.hinting = False
        options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
        options.notdef_outline = True
        subsetter = Subsetter(options)
        subsetter.populate(unicodes=WANTED)
        subsetter.subset(font)

        full = f"AtkinsonHyperlegibleNext-{name}"
        for record in font["name"].names:
            text = {
                1: "Atkinson Hyperlegible Next",
                2: name,
                3: full,
                4: f"Atkinson Hyperlegible Next {name}",
                6: full,
            }.get(record.nameID)
            if text:
                record.string = text
        # The web fonts leave out what the licence says about itself.
        for windows in [r for r in font["name"].names if r.nameID == 14]:
            font["name"].setName(LICENCE, 13, windows.platformID, windows.platEncID, windows.langID)
        # The same bytes from the same source, whenever it runs.
        font.recalcTimestamp = False
        source = TTFont(PACKAGE / f"files/atkinson-hyperlegible-next-latin-wght-{style}.woff2")["head"]
        font["head"].created, font["head"].modified = source.created, source.modified
        path = OUT / f"{full}.ttf"
        font.save(path)
        print(f"{path.relative_to(ROOT)}: {len(font.getBestCmap())} characters, {path.stat().st_size} bytes")
    PUBLISHED.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(PACKAGE / "LICENSE", PUBLISHED)


if __name__ == "__main__":
    main()
