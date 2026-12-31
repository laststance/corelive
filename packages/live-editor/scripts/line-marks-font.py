# /// script
# requires-python = ">=3.11"
# dependencies = ["fonttools==4.69.1"]
# ///
"""Builds the font that gives `- [x] ` and `- [ ] ` no width, and writes it into src/editor/lineMarksFont.ts.

Run it with `uv run packages/live-editor/scripts/line-marks-font.py` after a change.

The font has no picture of any letter. It knows the printable ASCII characters only to find the marks:
1. `hide` turns the six characters of a mark into one glyph of width 0.
2. `leave` turns every other character into .notdef, which means "I do not have it".
   Chromium then takes that character from the next font of the note, as if this one were not there.

It must not know the space: the first font that has one decides the line height, the width of a tab
and the fonts for Japanese and other writing. So the spaces of a mark are .notdef here, like every
character outside ASCII. canHideLineMarks in lineMarks.ts turns the font off where that would hide other text.
"""

import base64
import pathlib
from io import BytesIO

from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

GLYPHS = {"dash": "-", "open": "[", "x": "x", "close": "]"}
PRINTABLE_ASCII = range(0x21, 0x7F)
# In front of these a "- [ ] " is shaped from its end. An x always starts a Latin run.
RIGHT_TO_LEFT = ["hebr", "arab", "syrc", "thaa", "nko ", "adlm"]
FEATURES = f"""
languagesystem DFLT dflt;
languagesystem latn dflt;
{"".join(f"languagesystem {script} dflt; " for script in RIGHT_TO_LEFT)}
lookup hide {{
  sub dash .notdef open x close .notdef by mark;
  sub dash .notdef open .notdef close .notdef by mark;
}} hide;
lookup hideFromEnd {{
  sub .notdef close .notdef open .notdef dash by mark;
}} hideFromEnd;
lookup leave {{
  sub [dash open x close other] by .notdef;
}} leave;
feature ccmp {{
  lookup hide;
  lookup leave;
  {"".join(f"script {script}; lookup hideFromEnd; " for script in RIGHT_TO_LEFT)}
}} ccmp;
"""

order = [".notdef", *GLYPHS, "other", "mark"]
builder = FontBuilder(1000, isTTF=True)
builder.setupGlyphOrder(order)
names = {char: name for name, char in GLYPHS.items()}
builder.setupCharacterMap({code: names.get(chr(code), "other") for code in PRINTABLE_ASCII})
# Chromium refuses a font without any outline, so .notdef has one. It is never drawn.
pen = TTGlyphPen(None)
pen.moveTo((0, 0))
pen.lineTo((0, 1))
pen.lineTo((1, 0))
pen.closePath()
outline = pen.glyph()
builder.setupGlyf({name: outline if name == ".notdef" else TTGlyphPen(None).glyph() for name in order})
builder.setupHorizontalMetrics({name: (0, 0) for name in order})
builder.setupHorizontalHeader(ascent=950, descent=-250)
builder.setupNameTable({"familyName": "CoreLive Line Marks", "styleName": "Regular"})
builder.setupOS2(sTypoAscender=950, sTypoDescender=-250, usWinAscent=950, usWinDescent=250)
builder.setupPost(keepGlyphNames=False)
addOpenTypeFeaturesFromString(builder.font, FEATURES)
# The same bytes for each run.
builder.font["head"].created = builder.font["head"].modified = 3_000_000_000
builder.font.recalcTimestamp = False
out = BytesIO()
builder.save(out)

target = pathlib.Path(__file__).parent.parent / "src/editor/lineMarksFont.ts"
source = target.read_text()
start, end = "const LINE_MARKS_FONT =\n  '", "'\n"
before, _, rest = source.partition(start)
_, _, after = rest.partition(end)
target.write_text(before + start + base64.b64encode(out.getvalue()).decode() + end + after)
print(f"{len(out.getvalue())} bytes")
