// Tiny static server for out/ (Node stdlib only).
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".spz": "application/octet-stream", ".txt": "text/plain", ".ico": "image/x-icon" };
const root = resolve(process.cwd(), process.env.ROOT || "out");
const port = Number(process.env.PORT || 4173);
// Apply vercel.json headers (same cache policy as production) unless NOHEADERS=1.
const rules = process.env.NOHEADERS ? [] : (JSON.parse(readFileSync("vercel.json", "utf8")).headers ?? []).map((h) => ({ re: new RegExp("^" + h.source + "$"), headers: Object.fromEntries(h.headers.map((x) => [x.key, x.value])) }));
createServer(async (req, res) => {
  let p = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "");
  if (p.includes("..")) { res.writeHead(400).end(); return; }
  let f = join(root, p);
  try { if ((await stat(f)).isDirectory()) f = join(f, "index.html"); } catch { f = join(root, p + ".html"); }
  try { const b = await readFile(f); const extra = Object.assign({}, ...rules.filter((r) => r.re.test("/" + p.split("\\").join("/"))).map((r) => r.headers));
    res.writeHead(200, { "content-type": types[extname(f)] || "application/octet-stream", ...extra }).end(b); }
  catch { res.writeHead(404).end("not found"); }
}).listen(port, () => console.log("serving out/ on " + port));
