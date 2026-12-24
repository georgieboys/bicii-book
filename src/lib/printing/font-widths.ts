/**
 * How wide each character of the labels' fonts is, in thousandths of the
 * text size: the metrics of the PDF standard fonts (Helvetica,
 * Helvetica-Bold, Courier-Bold), listed as the characters of each width. The
 * characters are the 218 the PDF can draw with them (WinAnsi), the same for
 * all three.
 *
 * Copied from @pdf-lib/standard-fonts 1.0.0 (MIT), which pdf-lib draws the
 * PDF with. That package holds all 14 fonts and the code to unpack them, 110
 * KB compressed before a phone could show a label.
 * tests/unit/printing/font-widths.test.ts compares the table with it for
 * every Unicode character. Pure.
 */

export type LabelFont = "regular" | "bold" | "mono";

const HELVETICA: Readonly<Record<number, string>> = {
  191: "'",
  222: "ijl‘’‚",
  260: "|¦",
  278: " !,./:;I[\\]ft\u00a0·ÌÍÎÏìíîï",
  333: "()-`r¡¨\u00ad¯²³´¸¹ˆ˜“”„‹›",
  334: "{}",
  350: "•",
  355: '"',
  365: "º",
  370: "ª",
  389: "*",
  400: "°",
  469: "^",
  500: "JcksvxyzçýÿšŸž",
  537: "¶",
  556: "#$0123456789?L_abdeghnopqu¢£¤¥§«µ»àáâãäåèéêëðñòóôõöùúûüþƒ–†‡€",
  584: "+<=>~¬±×÷",
  611: "FTZ¿ßøŽ",
  667: "&ABEKPSVXYÀÁÂÃÄÅÈÉÊËÝÞŠ",
  722: "CDHNRUwÇÐÑÙÚÛÜ",
  737: "©®",
  778: "GOQÒÓÔÕÖØ",
  833: "Mm",
  834: "¼½¾",
  889: "%æ",
  944: "Wœ",
  1000: "ÆŒ—…‰™",
  1015: "@",
};

const HELVETICA_BOLD: Readonly<Record<number, string>> = {
  238: "'",
  278: " ,./I\\ijl\u00a0·ÌÍÎÏìíîï‘’‚",
  280: "|¦",
  333: "!()-:;[]`ft¡¨\u00ad¯²³´¸¹ˆ˜‹›",
  350: "•",
  365: "º",
  370: "ª",
  389: "*r{}",
  400: "°",
  474: '"',
  500: "zž“”„",
  556: "#$0123456789J_aceksvxy¢£¤¥§«¶»àáâãäåçèéêëýÿšŸƒ–†‡€",
  584: "+<=>^~¬±×÷",
  611: "?FLTZbdghnopquµ¿ßðñòóôõöøùúûüþŽ",
  667: "EPSVXYÈÉÊËÝÞŠ",
  722: "&ABCDHKNRUÀÁÂÃÄÅÇÐÑÙÚÛÜ",
  737: "©®",
  778: "GOQwÒÓÔÕÖØ",
  833: "M",
  834: "¼½¾",
  889: "%mæ",
  944: "Wœ",
  975: "@",
  1000: "ÆŒ—…‰™",
};

function byCharacter(table: Readonly<Record<number, string>>): Map<string, number> {
  const widths = new Map<string, number>();
  for (const [width, characters] of Object.entries(table)) {
    for (const ch of characters) widths.set(ch, Number(width));
  }
  return widths;
}

const regular = byCharacter(HELVETICA);

/** Each font's width of a character; a character it cannot draw is not in the map. */
export const GLYPH_WIDTHS: Readonly<Record<LabelFont, ReadonlyMap<string, number>>> = {
  regular,
  bold: byCharacter(HELVETICA_BOLD),
  // Courier is fixed pitch.
  mono: new Map([...regular.keys()].map((ch) => [ch, 600])),
};
