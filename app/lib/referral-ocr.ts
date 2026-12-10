import type { PDFPageProxy } from "pdfjs-dist";

export async function readScannedReferralPage(page: PDFPageProxy) {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(3, 2400 / Math.max(base.width, base.height)) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  try {
    await page.render({ canvas, viewport }).promise;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The scanned referral could not be rendered.");
    const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const pixels = new Uint8Array(canvas.width * canvas.height);
    let darkPixels = 0;
    for (let i = 0; i < pixels.length; i++) {
      const j = 4 * i;
      pixels[i] = (77 * rgba[j] + 150 * rgba[j + 1] + 29 * rgba[j + 2]) >> 8;
      if (pixels[i] < 160) darkPixels++;
    }
    try {
      const response = await fetch(`http://127.0.0.1:43111/referral/ocr?width=${canvas.width}&height=${canvas.height}`, {
        method: "POST", redirect: "error", headers: { "Content-Type": "application/octet-stream" }, body: pixels, signal: AbortSignal.timeout(40000),
      });
      const result = await response.json();
      if (!response.ok || !result || typeof result !== "object" || !("text" in result) || typeof result.text !== "string") throw new Error();
      if (!result.text.trim() && darkPixels > 100) throw new Error();
      return result.text;
    } catch {
      throw new Error("This scan needs local Windows OCR. Open the updated desktop app with an OCR language installed, or choose a searchable PDF. The referral was kept.");
    } finally { pixels.fill(0); }
  } finally { canvas.width = canvas.height = 0; }
}
