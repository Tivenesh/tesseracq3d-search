// Repro for "typing while the model loads lost the text". Usage: node scripts/repro-typing.mjs <url>
import { chromium } from "playwright";
const url = process.argv[2] || "http://localhost:4173/";
const b = await chromium.launch();
async function trial(name, delayJs) {
  const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  if (delayJs) await p.route("**/_next/static/chunks/**", async (r) => { await new Promise((x) => setTimeout(x, delayJs)); r.continue(); });
  await p.goto(url, { waitUntil: "domcontentloaded" });
  await p.locator("#q").waitFor();
  await p.locator("#q").click();
  await p.keyboard.type("spro", { delay: 40 });
  await p.waitForTimeout(delayJs ? delayJs + 1500 : 200);
  await p.keyboard.type("uts", { delay: 120 }); // keep typing while the model loads
  await p.waitForTimeout(1500);
  console.log(name, JSON.stringify(await p.locator("#q").inputValue()));
}
await trial("normal      ", 0);
await trial("slow-js 3s  ", 3000);
await b.close();
