import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./read-referral-page.ps1", import.meta.url));
let busy = false;

export async function handleReferralOcr(request, url, reply) {
  if (request.method !== "POST") return reply(405, { error: "Use POST for referral OCR." });
  if (process.platform !== "win32") return reply(503, { error: "Scanned referrals require Windows desktop OCR." });
  if (busy) return reply(409, { error: "Another referral page is being read. Try again shortly." });
  const width = Number(url.searchParams.get("width")), height = Number(url.searchParams.get("height"));
  if (![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 2400) ||
      request.headers["content-type"] !== "application/octet-stream" ||
      Number(request.headers["content-length"]) !== width * height) {
    return reply(400, { error: "Invalid referral page dimensions." });
  }
  busy = true;
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > width * height) throw new Error("Invalid image");
      chunks.push(chunk);
    }
    if (size !== width * height) throw new Error("Incomplete image");
    const text = await new Promise((resolve, reject) => {
      const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script, String(width), String(height)], {
        windowsHide: true, stdio: ["pipe", "pipe", "ignore"], timeout: 30000,
      });
      let output = "";
      child.stdout.setEncoding("utf8").on("data", chunk => { output += chunk; });
      child.on("error", reject);
      child.stdin.on("error", reject);
      child.on("close", code => code === 0 ? resolve(output.trim()) : reject(new Error("OCR failed")));
      child.stdin.end(Buffer.concat(chunks));
    });
    reply(200, { text });
  } catch {
    reply(422, { error: "Windows OCR could not read the page. Check that a Windows OCR language is installed, or choose a searchable PDF." });
  } finally { busy = false; }
}
