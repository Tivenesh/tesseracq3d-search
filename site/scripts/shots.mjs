// Screenshots for the restyle review. Usage: node scripts/shots.mjs [baseUrl]
import { chromium, webkit, devices } from "playwright";
const base = process.argv[2] || "http://localhost:4173/";
const EV = new URL("../../.evidence/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
async function snap(p, path) {
  for (let i = 0; i < 4; i++) { try { await p.screenshot({ path, timeout: 60000 }); return; } catch (e) { console.log("retry screenshot", path.split("/").pop(), String(e).slice(0, 80)); await p.waitForTimeout(800); } }
}
async function go(name, launch, ctxOpts) {
  const b = await launch();
  const p = await (await b.newContext(ctxOpts)).newPage();
  const errs = [];
  p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  p.on("pageerror", (e) => errs.push("pageerror " + e.message));
  const t0 = Date.now();
  await p.goto(base, { waitUntil: "commit" });
  await p.waitForTimeout(700);
  await snap(p, `${EV}restyle-${name}-1-preloader-a.png`);
  await p.waitForTimeout(500);
  await snap(p, `${EV}restyle-${name}-1-preloader-b.png`);
  await p.waitForFunction(() => document.documentElement.dataset.door === "open", null, { timeout: 15000 });
  console.log(name, "door open at", Date.now() - t0, "ms");
  await p.waitForTimeout(4200);
  await snap(p, `${EV}restyle-${name}-2-hero.png`);
  await p.getByRole("button", { name: "green leaf", exact: true }).click();
  await p.waitForTimeout(2600);
  await snap(p, `${EV}restyle-${name}-3-green-leaf.png`);
  await p.evaluate(() => document.querySelector("#how").scrollIntoView({ behavior: "instant" }));
  await p.waitForTimeout(700);
  await snap(p, `${EV}restyle-${name}-4-how.png`);
  await p.evaluate(() => document.querySelector("#eval").scrollIntoView({ behavior: "instant" }));
  await p.waitForTimeout(500);
  await snap(p, `${EV}restyle-${name}-5-eval.png`);
  console.log(name, "errors:", errs);
  await b.close();
}
const only = process.argv[3];
if (!only || only === "desktop") await go("desktop", () => chromium.launch({ headless: false, args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu"] }), { viewport: { width: 1440, height: 900 } });
if (!only || only === "iphone") await go("iphone", () => webkit.launch(), { ...devices["iPhone 14"] });
