import { chromium } from "playwright";
const b = await chromium.launch({ headless: false, args: ["--use-angle=d3d11", "--ignore-gpu-blocklist"] });
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto("http://localhost:4173/"); await p.waitForTimeout(3000);
await p.locator("#how").scrollIntoViewIfNeeded(); await p.waitForTimeout(800);
await p.screenshot({ path: "../.evidence/desktop-chromium-4-sections.png", fullPage: false, timeout: 60000 });
await p.locator("#eval").scrollIntoViewIfNeeded(); await p.evaluate(() => scrollBy(0, 300)); await p.waitForTimeout(800);
await p.screenshot({ path: "../.evidence/desktop-chromium-5-eval.png", timeout: 60000 });
await b.close();
