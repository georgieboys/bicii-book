// @vitest-environment node
import { Encodings, Font, FontNames } from "@pdf-lib/standard-fonts";
import { describe, expect, it } from "vitest";

import { textWidthMm, toWinAnsi, type LabelFont } from "@/lib/printing/metrics";

// The label on screen and the one in the PDF break their lines at the same
// character only while src/lib/printing/font-widths.ts says exactly what the
// package pdf-lib draws with says, so every character is compared.
const FONTS: Record<LabelFont, Font> = {
  regular: Font.load(FontNames.Helvetica),
  bold: Font.load(FontNames.HelveticaBold),
  mono: Font.load(FontNames.CourierBold),
};
const { WinAnsi } = Encodings;

/** Every code point with its character, the halves of a pair included. */
function* characters(): Generator<[number, string]> {
  for (let cp = 0; cp <= 0x10ffff; cp++) yield [cp, String.fromCodePoint(cp)];
}

// 1.1 million characters each: half a second, but 6 s once on a busy machine.
describe("the labels' own width table", { timeout: 60_000 }, () => {
  it("draws the characters the PDF's fonts draw, and puts ? for every other", () => {
    const wrong: string[] = [];
    let drawn = 0;
    for (const [cp, ch] of characters()) {
      const drawable = WinAnsi.canEncodeUnicodeCodePoint(cp);
      if (drawable) drawn++;
      // Any white space is one space before the fonts are asked.
      const expected = /\s/.test(ch) ? " " : drawable ? ch : "?";
      if (toWinAnsi(ch) !== expected) wrong.push(`U+${cp.toString(16)}`);
    }
    expect(wrong).toEqual([]);
    expect(drawn).toBe(218);
  });

  it.each(Object.keys(FONTS) as LabelFont[])("measures every character of %s alike", (font) => {
    const wrong: string[] = [];
    for (const [cp, ch] of characters()) {
      const glyph = WinAnsi.canEncodeUnicodeCodePoint(cp)
        ? WinAnsi.encodeUnicodeCodePoint(cp).name
        : "question";
      const expected = (FONTS[font].getWidthOfGlyph(glyph)! / 1000) * 3.2;
      if (textWidthMm(ch, font, 3.2) !== expected) wrong.push(`U+${cp.toString(16)}`);
    }
    expect(wrong).toEqual([]);
  });
});
