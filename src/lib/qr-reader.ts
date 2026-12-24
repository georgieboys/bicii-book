import BinaryBitmap from "@zxing/library/esm/core/BinaryBitmap";
import HybridBinarizer from "@zxing/library/esm/core/common/HybridBinarizer";
import QRCodeReader from "@zxing/library/esm/core/qrcode/QRCodeReader";
import RGBLuminanceSource from "@zxing/library/esm/core/RGBLuminanceSource";

/**
 * Reads QR codes for browsers that cannot do it themselves (no
 * BarcodeDetector for QR codes: Firefox, and iPhones, where Safari keeps
 * its own switched off). The Scan screen downloads it only there.
 *
 * It is ZXing's QR reader, from the four files it needs. Importing
 * @zxing/library by its name, as @zxing/browser does, brings every barcode
 * format and writer: 120 KB compressed against 25, because the package does
 * not tell a bundler that it may leave files out.
 * tests/unit/qr-reader.test.tsx holds this one against @zxing/browser's
 * BrowserQRCodeReader on rendered labels.
 */

const reader = new QRCodeReader();

/** The text of the QR code in a picture (RGBA, as a canvas gives it), or null when none is readable. */
export function readQr(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): string | null {
  const grey = new Uint8ClampedArray(width * height);
  for (let i = 0, p = 0; i < grey.length; i++, p += 4) {
    // 0.299 R + 0.587 G + 0.114 B, rounded.
    grey[i] = (306 * rgba[p] + 601 * rgba[p + 1] + 117 * rgba[p + 2] + 0x200) >> 10;
  }
  const source = new RGBLuminanceSource(grey, width, height);
  try {
    return reader.decode(new BinaryBitmap(new HybridBinarizer(source))).getText();
  } catch {
    // ZXing throws for a picture with no code, or with one it cannot make out.
    return null;
  }
}

/**
 * As much of the browser's BarcodeDetector as the scanner uses, on readQr:
 * the code in a video's current frame, at the camera's own size. Throws
 * when the browser gives no canvas to look at the frame with.
 */
export function createQrDetector() {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("No canvas to read camera frames with");
  return {
    async detect(video: HTMLVideoElement): Promise<{ rawValue: string }[]> {
      const { videoWidth: width, videoHeight: height } = video;
      // The camera turns with the phone.
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      context.drawImage(video, 0, 0);
      const text = readQr(context.getImageData(0, 0, width, height).data, width, height);
      return text === null ? [] : [{ rawValue: text }];
    },
  };
}
