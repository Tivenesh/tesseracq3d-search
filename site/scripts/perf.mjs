// FPS / idle-render probe, Chromium headed on the real GPU. Usage: node scripts/perf.mjs <url> <label> [idleWaitMs]
// Counts real renderer.render() calls (the hero's __t3d.viewer), so on-demand rendering shows up as fewer frames.
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
const [url = "http://localhost:4173/", label = "run", idleWait = "0"] = process.argv.slice(2);
const EV = new URL("../../.evidence/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

const b = await chromium.launch({ headless: false, args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu"] });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
await p.addInitScript(() => {
  window.__raf = 0;
  const r = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => r((t) => { window.__raf++; cb(t); });
  window.__long = [];
  try { new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push([e.startTime, Math.round(e.duration)]))).observe({ entryTypes: ["longtask"] }); } catch {}
});
await p.goto(url);
await p.waitForFunction(() => window.__t3d, null, { timeout: 120000 });
await p.evaluate(() => {
  const rd = window.__t3d.viewer.renderer;
  const orig = rd.render.bind(rd);
  window.__frames = [];
  const sc = window.__t3d.viewer.scene;
  rd.render = (...a) => { if (a[0] === sc) { const n = performance.now(), f = window.__frames; if (!f.length || n - f[f.length - 1] > 3) f.push(n); } return orig(...a); };
});
const stats = (ts) => {
  const d = []; for (let i = 1; i < ts.length; i++) d.push(ts[i] - ts[i - 1]);
  if (!d.length) return { frames: ts.length };
  const s = [...d].sort((a, b) => a - b);
  const dur = ts[ts.length - 1] - ts[0];
  return { frames: ts.length, fps: +(ts.length / (dur / 1000)).toFixed(1), p50ms: +s[Math.floor(s.length * 0.5)].toFixed(1), p95ms: +s[Math.floor(s.length * 0.95)].toFixed(1), maxms: +s[s.length - 1].toFixed(1), over25ms: d.filter((x) => x > 25).length };
};
const window_ = async (ms, act) => {
  const t0 = await p.evaluate(() => { window.__frames = []; return performance.now(); });
  await act();
  await p.waitForTimeout(ms);
  const ts = await p.evaluate(() => window.__frames);
  const long = (await p.evaluate(() => window.__long)).filter(([s]) => s >= t0).map(([, d]) => d);
  return { ...stats(ts), longTasks: long.length, longMax: Math.max(0, ...long) };
};
const out = { label, url };
// intro (camera pull-in, 2.8 s) starts right after splat ready
out.intro = await window_(3000, async () => {});
await p.waitForTimeout(500);
// orbit: drag in circles for 3 s
out.orbit = await window_(3200, async () => {
  const cx = 720, cy = 330;
  await p.mouse.move(cx, cy); await p.mouse.down();
  const t0 = Date.now(); let i = 0;
  (async () => { while (Date.now() - t0 < 3000) { i++; await p.mouse.move(cx + Math.cos(i / 8) * 260, cy + Math.sin(i / 8) * 40); await p.waitForTimeout(8); } await p.mouse.up(); })();
});
// fly-to: warm the model (needed in the old build) then click a chip
await p.locator("#q").focus();
await p.waitForFunction(() => document.querySelector("[data-testid=status]")?.textContent?.includes("ready"), null, { timeout: 300000 });
out.flyTo = await window_(2200, async () => { await p.getByRole("button", { name: "green leaf", exact: true }).click(); });
// idle: nothing happens; wait, then count render calls and rAF callbacks over 3 s
await p.waitForTimeout(Number(idleWait));
await p.evaluate(() => { window.__raf = 0; });
out.idle3s = await window_(3000, async () => {});
out.idle3s.rafCallbacks = await p.evaluate(() => window.__raf);
await b.close();
console.log(JSON.stringify(out, null, 2));
writeFileSync(`${EV}perf-${label}.json`, JSON.stringify(out, null, 2));
