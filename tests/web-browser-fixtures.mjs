import { Buffer } from "node:buffer";

export async function openTestPage(browser, url, initScript) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  await context.route("**/*", route => {
    const request = route.request();
    return request.method() === "GET" && request.url().startsWith(url)
      ? route.continue()
      : route.abort();
  });
  await context.addInitScript(() => {
    Object.defineProperty(window, "showOpenFilePicker", { configurable: true, value: undefined });
  });
  if (initScript) await context.addInitScript(initScript);
  const page = await context.newPage();
  await page.goto(url);
  return { page, context };
}

// Keep regression fixtures in memory. The byte offsets below form a one-page PDF.
function textPdf(lines) {
  const rows = lines.map(line => "(" + line.replace(/[\\()]/g, "\\$&") + ") Tj T*");
  const stream = ["BT /F1 10 Tf 36 755 Td 14 TL", ...rows, "ET"].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + Buffer.byteLength(stream) + " >>\nstream\n" + stream + "\nendstream",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = ["0000000000 65535 f "];
  for (const [index, object] of objects.entries()) {
    offsets.push(String(Buffer.byteLength(pdf)).padStart(10, "0") + " 00000 n ");
    pdf += (index + 1) + " 0 obj\n" + object + "\nendobj\n";
  }
  const xref = Buffer.byteLength(pdf);
  return Buffer.from(pdf + "xref\n0 6\n" + offsets.join("\n") +
    "\ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n");
}

export async function uploadPdf(page, buttonName, filename, lines) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: buttonName, exact: true }).click();
  await (await chooser).setFiles({ name: filename, mimeType: "application/pdf", buffer: textPdf(lines) });
}
