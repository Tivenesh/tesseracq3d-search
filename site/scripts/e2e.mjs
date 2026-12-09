// Playwright check against the static export (out/ served on :4173). Usage: node scripts/e2e.mjs [chromium|webkit]
// Chromium runs headed on the real GPU. Checks: splat renders, chips are instant and need no model, the model loads
// only on focus/typing, free text works after load, "keyboard" has no match, typed text survives the model load,
// text parity, wheel does not trap scroll, no console errors, no failed requests.
import { chromium, webkit, devices } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
const EV = new URL("../../.evidence/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const regions = JSON.parse(readFileSync("public/scene/regions.json", "utf8"));
const parity = JSON.parse(readFileSync("public/scene/text-parity.json", "utf8"));
const URL_ = process.env.URL_ || "http://localhost:4173/";
const report = { runs: [] };
const fails = [];
const check = (ok, msg) => { if (!ok) fails.push(msg); console.log(ok ? "PASS" : "FAIL", msg); };

async function run(name, launch, ctxOpts, doParity) {
  const out = { name, errors: [], bad: [], hf: [], chips: {}, searches: {} };
  const b = await launch();
  const ctx = await b.newContext(ctxOpts);
  const p = await ctx.newPage();
  p.on("console", (m) => { if (m.type() === "error") out.errors.push(m.text() + " @ " + m.location().url); });
  p.on("pageerror", (e) => out.errors.push("pageerror: " + e.message));
  p.on("response", (r) => { if (r.status() >= 400) out.bad.push(r.status() + " " + r.url()); });
  p.on("request", (r) => { if (/huggingface|hf\.co|onnx|\.wasm/.test(r.url())) out.hf.push(r.url().slice(0, 90)); });
  const t0 = Date.now();
  await p.goto(URL_);
  await p.waitForFunction(() => document.documentElement.dataset.door === "open", null, { timeout: 30000 });
  out.doorOpenMs = Date.now() - t0;
  try {
    await p.waitForFunction(() => window.__t3d, null, { timeout: 120000 });
    out.splat = "rendered";
  } catch { out.splat = "FAILED to initialise"; }
  check(out.splat === "rendered", `${name}: splat viewer initialised`);
  await p.waitForTimeout(4500); // intro
  await p.screenshot({ path: `${EV}${name}-1-splat.png`, timeout: 120000 });

  // 1. Chips: instant, and the model has NOT been requested (no focus, no typing yet).
  for (const q of ["green leaf", "crab stick", "keyboard"]) {
    // click -> result rendered, measured in the page with a MutationObserver
    await p.evaluate(() => { window.__chipT = null; const a = document.querySelector("[data-testid=result]"); window.__chipObs?.disconnect(); window.__chipObs = new MutationObserver(() => { if (a.dataset.state !== "idle" && window.__chipT === null && window.__clickAt) window.__chipT = performance.now() - window.__clickAt; }); window.__chipObs.observe(a, { attributes: true, childList: true, subtree: true }); });
    await p.evaluate((qq) => { window.__clickAt = performance.now(); window.__chipT = null; [...document.querySelectorAll("ul[aria-label='Example searches'] button")].find((x) => x.textContent === qq).click(); }, q);
    await p.waitForFunction(() => window.__chipT !== null, null, { timeout: 5000 });
    const chipMs = await p.evaluate(() => window.__chipT);
    await p.waitForTimeout(2600); // fly-to
    const state = await p.locator("[data-testid=result]").getAttribute("data-state");
    const text = (await p.locator("[data-testid=result]").innerText()).replace(/\s+/g, " ");
    const pin = await p.locator("[data-testid=pin-label]").evaluate((el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.bottom), op: getComputedStyle(el.closest("[aria-hidden]")).opacity }; });
    out.chips[q] = { state, chipMs: +chipMs.toFixed(1), text, pin };
    await p.screenshot({ path: `${EV}${name}-2-chip-${q.replace(" ", "-")}.png`, timeout: 120000 });
  }
  out.modelRequestedBeforeFocus = out.hf.length > 0;
  check(!out.modelRequestedBeforeFocus, `${name}: no model/HF/wasm request before focus or typing (${out.hf.length})`);
  check(out.chips["green leaf"].state === "match" && out.chips["crab stick"].state === "match", `${name}: green leaf and crab stick chips match`);
  const reg = (t) => /region (\d+)/i.exec(t)?.[1];
  check(reg(out.chips["green leaf"].text) !== reg(out.chips["crab stick"].text), `${name}: green leaf (region ${reg(out.chips["green leaf"].text)}) and crab stick (region ${reg(out.chips["crab stick"].text)}) land on different regions`);
  const ctr = (t) => regions.regions.find((r) => String(r.id) === reg(t)).center;
  const dist = Math.hypot(...ctr(out.chips["green leaf"].text).map((v, i) => v - ctr(out.chips["crab stick"].text)[i]));
  check(dist > 0.05, `${name}: the two regions are ${dist.toFixed(3)} apart in the scene (the camera flies each pin to screen centre)`);
  check(out.chips["keyboard"].state === "none", `${name}: keyboard chip gives no match`);
  check(out.chips["green leaf"].chipMs < 100 && out.chips["crab stick"].chipMs < 100, `${name}: chip click to result under 100 ms (${out.chips["green leaf"].chipMs}, ${out.chips["crab stick"].chipMs})`);

  // 2. Typing loads the model; text typed while it loads is kept.
  await p.locator("#q").fill("");
  await p.locator("#q").click();
  await p.keyboard.type("spro", { delay: 30 });
  await p.keyboard.type("uts", { delay: 150 }); // still typing while the model downloads
  check((await p.locator("#q").inputValue()) === "sprouts", `${name}: text typed while the model loads is kept`);
  await p.waitForFunction(() => document.querySelector("[data-testid=status]")?.textContent?.includes("ready"), null, { timeout: 300000 });
  check((await p.locator("#q").inputValue()) === "sprouts", `${name}: text still there after the model is ready`);
  out.modelRequestedAfterTyping = out.hf.length > 0;
  check(out.modelRequestedAfterTyping, `${name}: model was requested once the box was used`);
  for (const q of ["sprouts", "keyboard"]) {
    await p.locator("#q").fill(q);
    const t1 = Date.now();
    await p.locator("#q").press("Enter");
    await p.waitForFunction((qq) => { const a = document.querySelector("[data-testid=result]"); return a && a.dataset.state !== "idle" && a.textContent.includes(qq); }, q, { timeout: 30000 });
    const ms = Date.now() - t1;
    await p.waitForTimeout(2600);
    const state = await p.locator("[data-testid=result]").getAttribute("data-state");
    const text = (await p.locator("[data-testid=result]").innerText()).replace(/\s+/g, " ");
    out.searches[q] = { state, text, enterToResultMs: ms };
    await p.screenshot({ path: `${EV}${name}-3-typed-${q}.png`, timeout: 120000 });
  }
  check(out.searches["sprouts"].state === "match", `${name}: free text "sprouts" matches after model load (${out.searches.sprouts.enterToResultMs} ms incl. network wait)`);
  check(out.searches["keyboard"].state === "none", `${name}: typed "keyboard" gives no match`);

  if (doParity) {
    const res = await p.evaluate(async (qs) => {
      const o = {};
      for (const q of qs) { const t0 = performance.now(); const { embedding } = await window.__t3dEncode(q); o[q] = { e: Array.from(embedding), ms: performance.now() - t0 }; }
      return o;
    }, parity.queries.map((q) => q.query));
    out.parity = parity.queries.map((q) => {
      const a = res[q.query].e; const bb = q.embedding;
      let d = 0, na = 0, nb = 0; for (let i = 0; i < a.length; i++) { d += a[i] * bb[i]; na += a[i] ** 2; nb += bb[i] ** 2; }
      return { query: q.query, cosine: +(d / Math.sqrt(na * nb)).toFixed(5), encodeMs: Math.round(res[q.query].ms) };
    });
    check(out.parity.every((x) => x.cosine > 0.99), `${name}: text parity cosine > 0.99 (${out.parity.map((x) => x.cosine).join(", ")})`);
  }
  // wheel must not trap scroll
  const y0 = await p.evaluate(() => scrollY);
  if (!ctxOpts.isMobile) { await p.mouse.move(700, 300); await p.mouse.wheel(0, 600); } else await p.evaluate(() => scrollBy(0, 600));
  await p.waitForTimeout(900);
  out.wheelScrolledPage = (await p.evaluate(() => scrollY)) > y0;
  check(out.wheelScrolledPage, `${name}: wheel over the canvas scrolls the page`);
  await p.screenshot({ path: `${EV}${name}-4-scrolled.png`, fullPage: false, timeout: 120000 });
  check(out.errors.length === 0, `${name}: no console errors ${JSON.stringify(out.errors)}`);
  check(out.bad.length === 0, `${name}: no failed requests ${JSON.stringify(out.bad)}`);
  report.runs.push(out);
  await b.close();
}

const only = process.argv[2];
if (!only || only === "chromium")
  await run("desktop-chromium", () => chromium.launch({ headless: false, args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu"] }), { viewport: { width: 1440, height: 900 } }, true);
if (!only || only === "webkit")
  await run("iphone-webkit", () => webkit.launch(), { ...devices["iPhone 14"] }, true);
writeFileSync(`${EV}e2e-report.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
console.log(fails.length ? `\n${fails.length} FAILED:\n` + fails.join("\n") : "\nALL CHECKS PASSED");
process.exit(fails.length ? 1 : 0);
