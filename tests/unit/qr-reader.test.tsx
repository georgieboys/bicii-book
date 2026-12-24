// @vitest-environment node
import { BrowserQRCodeReader } from "@zxing/browser";
import { toBuffer } from "qrcode";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";

import { composeLabel } from "@/lib/printing/compose";
import { LabelSvg } from "@/lib/printing/label-svg";
import { SAMPLE_CONTENT } from "@/lib/printing/samples";
import { labelLayoutSchema } from "@/lib/printing/schemas";
import type { LabelKind } from "@/lib/printing/types";
import { readQr } from "@/lib/qr-reader";

import { DEFAULT_LAYOUTS } from "../fixtures/label-layouts";

// The scanner reads with the four parts of ZXing it needs (qr-reader.ts),
// not with the whole of @zxing/browser as it did. These photograph real
// labels as a phone may see them (near, far, turned, leaning, out of focus,
// grainy, faded, in shade) and hold the reader to that one: the same answer
// for every picture, a text or nothing.

/** The camera's picture, in pixels each way. */
const FRAME = 256;
/** Where the QR code is in the pictures below: a square of 280 pixels. */
const QR = 280;

type Picture = { grey: Buffer; width: number; height: number; middle: [number, number] };

async function toPicture(image: Buffer, middle?: [number, number]): Promise<Picture> {
  const { data, info } = await sharp(image)
    .flatten({ background: "#ffffff" })
    .toColourspace("b-w")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  return { grey: data, width, height, middle: middle ?? [width / 2, height / 2] };
}

/** A label as it prints, 10 pixels per millimetre; `middle` is its QR code's. */
function label(kind: LabelKind): Promise<Picture> {
  const layout = labelLayoutSchema.parse(DEFAULT_LAYOUTS[kind]);
  const drawing = composeLabel({ widthMm: 58, heightMm: 40, layout }, SAMPLE_CONTENT[kind]);
  const svg = renderToStaticMarkup(<LabelSvg drawing={drawing} pxPerMm={10} />);
  return toPicture(Buffer.from(svg), [160, 200]);
}

type Shot = {
  /** How large the QR code appears, in pixels of the camera's picture. */
  size?: number;
  /** Degrees it is turned in the hand. */
  turn?: number;
  /** Degrees it leans back, and to the side. */
  lean?: [number, number];
  /** Out of focus by this many pixels. */
  blur?: number;
  /** Grain: how far a pixel may stray, out of 255. */
  grain?: number;
  /** 1 is black on white; less is a faded label or a dim shop. */
  contrast?: number;
  /** How much darker the picture is on its right side. */
  shade?: number;
};

/** Numbers from 0 to 1, the same ones every run. */
function random(seed: number) {
  let state = seed;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}

/** What the camera gives (RGBA) for `shot` of `picture`, the QR code in the middle. */
async function photograph(picture: Picture, shot: Shot): Promise<Uint8ClampedArray> {
  const { size = 150, turn = 0, lean = [0, 0], contrast = 1, shade = 0, grain = 0, blur } = shot;
  const { grey, width, height, middle } = picture;
  const [a, b, c] = [lean[0], lean[1], turn].map((degrees) => (degrees * Math.PI) / 180);
  const scale = size / QR;
  const distance = FRAME * 1.2;
  // Where a step right and a step down on the label go, in the camera's space.
  const right = [
    Math.cos(b) * Math.cos(c),
    Math.cos(a) * Math.sin(c) + Math.sin(a) * Math.sin(b) * Math.cos(c),
    Math.sin(a) * Math.sin(c) - Math.cos(a) * Math.sin(b) * Math.cos(c),
  ].map((step) => step * scale);
  const down = [
    -Math.cos(b) * Math.sin(c),
    Math.cos(a) * Math.cos(c) - Math.sin(a) * Math.sin(b) * Math.sin(c),
    Math.sin(a) * Math.cos(c) + Math.cos(a) * Math.sin(b) * Math.sin(c),
  ].map((step) => step * scale);

  let seen: Buffer = Buffer.alloc(FRAME * FRAME);
  for (let y = 0; y < FRAME; y++) {
    for (let x = 0; x < FRAME; x++) {
      // The line of sight through this pixel meets the label at (u, v).
      const sx = (x + 0.5 - FRAME / 2) / distance;
      const sy = (y + 0.5 - FRAME / 2) / distance;
      const m = right[0] - sx * right[2];
      const n = down[0] - sx * down[2];
      const o = right[1] - sy * right[2];
      const p = down[1] - sy * down[2];
      const u = (distance * (sx * p - sy * n)) / (m * p - n * o) + middle[0] - 0.5;
      const v = (distance * (sy * m - sx * o)) / (m * p - n * o) + middle[1] - 0.5;
      const left = Math.floor(u);
      const top = Math.floor(v);
      let light = 120; // the workbench behind the label
      if (left >= 0 && top >= 0 && left < width - 1 && top < height - 1) {
        const at = top * width + left;
        const above = grey[at] + (grey[at + 1] - grey[at]) * (u - left);
        const below = grey[at + width] + (grey[at + width + 1] - grey[at + width]) * (u - left);
        light = above + (below - above) * (v - top);
      }
      seen[y * FRAME + x] = (127 + (light - 127) * contrast) * (1 - (shade * x) / FRAME);
    }
  }
  if (blur) {
    seen = await sharp(seen, { raw: { width: FRAME, height: FRAME, channels: 1 } })
      .blur(blur)
      .toColourspace("b-w")
      .raw()
      .toBuffer();
  }
  const stray = random(1 + Math.round(size + turn + grain));
  const rgba = new Uint8ClampedArray(seen.length * 4);
  for (let i = 0; i < seen.length; i++) {
    const light = seen[i] + (stray() * 2 - 1) * grain;
    // A shop's warm light: less green, and less blue again.
    rgba[i * 4] = light;
    rgba[i * 4 + 1] = light * 0.95;
    rgba[i * 4 + 2] = light * 0.85;
    rgba[i * 4 + 3] = 255;
  }
  return rgba;
}

const whole = new BrowserQRCodeReader();

/** The answer of the reader the scanner had. */
function readBefore(rgba: Uint8ClampedArray): string | null {
  const context = { getImageData: () => ({ data: rgba }) };
  const canvas = { width: FRAME, height: FRAME, getContext: () => context };
  try {
    return whole.decodeFromCanvas(canvas as unknown as HTMLCanvasElement).getText();
  } catch {
    return null;
  }
}

/** `count` numbers from `from`, `step` apart. */
const steps = (from: number, step: number, count: number) =>
  Array.from({ length: count }, (_, i) => from + i * step);

const KINDS = ["product", "unit", "bike"] as const;

describe("readQr, beside the reader the scanner had", { timeout: 60_000 }, () => {
  let labels: Record<LabelKind, Picture>;
  beforeAll(async () => {
    labels = {
      product: await label("product"),
      unit: await label("unit"),
      bike: await label("bike"),
    };
  }, 60_000);

  /** Both readers on each shot; how many were read. */
  async function compare(shots: Shot[]): Promise<number> {
    let read = 0;
    for (const [i, shot] of shots.entries()) {
      const kind = KINDS[i % KINDS.length];
      const rgba = await photograph(labels[kind], shot);
      const answer = readQr(rgba, FRAME, FRAME);
      expect({ shot, answer }).toEqual({ shot, answer: readBefore(rgba) });
      if (answer === null) continue;
      expect(answer).toBe(SAMPLE_CONTENT[kind].qrPayload);
      read++;
    }
    return read;
  }

  // Each series runs from easy to hopeless. How many must be read is part of
  // the test: two readers that see nothing would agree on everything.
  it.each<[string, number, Shot[]]>([
    ["turned any way", 18, steps(0, 15, 24).map((turn) => ({ turn }))],
    ["near and far", 8, steps(30, 20, 11).map((size) => ({ size, turn: 8 }))],
    ["leaning back", 3, steps(-60, 15, 9).map((lean) => ({ lean: [lean, 0] }))],
    ["leaning to a corner", 3, steps(-60, 15, 9).map((l) => ({ lean: [l / 2, l], turn: 30 }))],
    ["out of focus", 2, steps(0.5, 0.5, 8).map((blur) => ({ blur, turn: 20 }))],
    ["grainy", 3, steps(5, 10, 8).map((grain) => ({ grain, turn: 70 }))],
    ["faded", 3, steps(0.05, 0.05, 8).map((contrast) => ({ contrast, turn: 110 }))],
    ["half in shade", 3, steps(0.25, 0.1, 8).map((shade) => ({ shade, turn: 200 }))],
  ])("reads the same labels %s", async (_, atLeast, shots) => {
    expect(await compare(shots)).toBeGreaterThanOrEqual(atLeast);
  });

  it("reads the same labels with several things wrong at once", async () => {
    const next = random(20261224);
    const upTo = (most: number) => (next() < 0.6 ? 0 : next() * most);
    const shots = steps(0, 1, 40).map((): Shot => ({
      size: 80 + next() * 110,
      turn: next() * 360,
      lean: [upTo(45) - upTo(45), upTo(45) - upTo(45)],
      blur: 0.3 + upTo(1.5),
      grain: upTo(16),
      contrast: 1 - upTo(0.8),
      shade: upTo(0.6),
    }));
    expect(await compare(shots)).toBeGreaterThanOrEqual(15);
  });

  it("gives any other code as its text, and nothing where there is no code", async () => {
    for (const text of [
      "P-000123",
      "0123456789",
      "WIFI:S:Café 自転車;P:1;;",
      "https://a.b/?c=%20",
    ]) {
      const code = await toPicture(await toBuffer(text, { scale: 280 / 33, margin: 2 }));
      const rgba = await photograph(code, { turn: 100 });
      expect(readBefore(rgba)).toBe(text);
      expect(readQr(rgba, FRAME, FRAME)).toBe(text);
    }
    const bench = await photograph(labels.product, { size: 3 });
    expect(readBefore(bench)).toBeNull();
    expect(readQr(bench, FRAME, FRAME)).toBeNull();
  });
});
