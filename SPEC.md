# Tesseracq3d Search: rebuild spec

Goal: a public, static, fast portfolio demo. You type any phrase ("crab stick", "green leaf"), and a pin lands on that thing in a live 3D gaussian-splat scan, with the source photos that support the match. Search runs in the browser in milliseconds, with no backend. Replaces the SuperSplat fork in the parent folder, which stays untouched.

## Layout (all inside `C:\BuildUrWeb\SuperSplat-AI\tesseracq3d\`)
- `pipeline/`: offline Python, run once on the local RTX 5060 GPU. Produces the data the site loads.
- `site/`: Next.js App Router + TypeScript + Tailwind 4 + GSAP + three.js + Spark (`@sparkjsdev/spark`) splat viewer + `@huggingface/transformers` (text encoder in a Web Worker). Static export (`output: 'export'`) so Vercel serves plain files with no functions.
- Do NOT edit anything outside `tesseracq3d/`. Read-only inputs live in the parent repo.

## Inputs (read-only)
- Splat: `scenes/chili-salmon-bowl/assets/chili-salmon-bowl/gsplat/chili-salmon-bowl.ply` (72 MB, 306,831 splats, CC0).
- COLMAP: `scenes/chili-salmon-bowl/assets/chili-salmon-bowl/{cameras,images,points3D}.bin`. 51 RGB views in `images/`, 3060x4080, SIMPLE_RADIAL.
- Existing parser and projection: `test/scene-alignment.py` (`load_colmap`, `project`). `spatial_search/geometry.py` shows how it's loaded and how the `scenes/chili-salmon-bowl/alignment.json` similarity maps COLMAP points to PLY coordinates. Reuse it; check the transform direction against `geometry.ground` before trusting it.
- Env: Python 3.13, torch 2.11 cu128 (CUDA works), transformers 5.12.1, scikit-learn, scipy, Pillow, onnxruntime. Node 22.19.0. Windows; use `npm.cmd`/`npx.cmd`.

## Data contract: `site/public/scene/regions.json`
```json
{
  "sceneId": "chili-salmon-bowl",
  "model": "Xenova/clip-vit-base-patch16",
  "dim": 512,
  "canonical": ["object", "things", "stuff", "texture"],
  "canonicalEmbeddings": "<base64 float32, 4*512>",
  "threshold": 0.0,
  "regions": [
    { "id": 0, "level": 0, "center": [x, y, z], "radius": r,
      "embedding": "<base64 float32, 512, L2-normalized>",
      "views": [ { "image": "crops/r0-v39.jpg", "viewId": 39, "score": 0.31 } ] }
  ]
}
```
`center` and `radius` are in ORIGINAL PLY coordinates, the same frame the splat loads in. The site applies the same object transform to the splat and the pin.

## Query algorithm (same in Python eval and the browser; keep both in step)
Params come from `regions.json` top-level fields: `temperature` (T=100, CLIP's logit_scale), `fineDelta` (0.2), `fineLevel` (2, the finest level), `threshold` (0.859).
1. Text embed `query` with the CLIP text tower, L2-normalize.
2. For each region, `s = cos(q, r)`, `s_c = cos(c, r)` for each canonical phrase c. Relevancy with temperature, following LangSplat: `rel = min over c of exp(T*s)/(exp(T*s)+exp(T*s_c))` (= `1/(1+exp(T*(s_c - s)))`).
3. Pick the region: `g` = argmax rel over all regions; `f` = argmax rel over regions with `level == fineLevel`. Chosen = `f` if `rel[f] >= rel[g] - fineDelta`, else `g`.
4. If `rel[chosen] < threshold`, return "No confident match". Otherwise return the chosen region's center and radius, plus its supporting crops.

## Pipeline steps (`pipeline/build_regions.py`, one command)
1. Load COLMAP points with their tracks. Transform xyz to PLY frame.
2. Multi-scale regions: k-means on xyz (optionally xyz + scaled color) at 3 levels, roughly k = 6, 24, 80. Drop clusters with fewer than about 15 points. This gives a bowl-sized scale and a leaf-sized scale.
3. For each region and each view where at least 8 of its points are observed (from tracks): crop the padded bbox (15%, min 96 px) of those 2D observations from the original JPEG. Embed with CLIP `openai/clip-vit-base-patch16` image tower on CUDA. Region embedding = L2-normalized mean of the top views (up to 3, by observed-point count; `topViews` in regions.json). Save the 2 best crops per region as about 256 px JPEGs to `site/public/scene/crops/`.
4. Canonical embeddings from the text tower. Pick `threshold` from the eval (below), not by hand-waving.
5. Eval `pipeline/eval.py` → `pipeline/eval-results.md` + `.json`:
   - Positives (expected region labelled by checking the crops, record HOW you labelled each): green leaf, crab stick, salmon, black bowl, wooden table, sauce/chili oil, microgreens/sprouts, plus others visible in the photos.
   - Negatives: keyboard, car, spoon, chopsticks, laptop, cat, coffee cup, banana.
   - Report top-1 hit rate on positives, rejection rate on negatives, and the threshold chosen. Be honest; do not tune on a test query and then report it as held out. Split the queries into tune and held-out sets.
6. Also write `pipeline/text-parity.json`: the Python text embeddings for 5 queries, so the site can prove its browser embeddings match (cosine > 0.99).

## Site requirements
- Splat: convert the PLY to a compact web format Spark loads (e.g. `.spz` or SOG, using an npm tool such as `@playcanvas/splat-transform` or Spark's own tooling). Target under 20 MB. Verify it renders the same as the PLY.
- One landing page: hero with the live splat, a search box with example chips, a pin plus a translucent sphere at the region, the GSAP camera fly-to, and supporting crop photos. Below it: "How it works" (pipeline in 4 steps), the eval table read from eval-results.json, a credits/CC0 note and a GitHub link placeholder.
- Text model loads lazily in a Web Worker with a progress state, and is cached by the browser. A search after load should take under 200 ms.
- Works on mobile WebGL2 (iPhone Safari): no WebGPU requirement. Mouse wheel over the canvas must not trap page scroll (use ctrl/pinch or a focus-to-interact overlay).
- Pass Lighthouse-style basics: semantic HTML, a11y labels, no console errors, `prefers-reduced-motion` respected.
- Dark visual style may borrow tokens from the old demo (`src/ui/scss/spatial-search-panel.scss`, fonts in `static/fonts/`), but keep it clean.

## Verification (required evidence, saved under `tesseracq3d/.evidence/`)
- `npm.cmd run build` passes (static export), plus lint and typecheck.
- Playwright on installed Chromium at desktop 1440 and iPhone-size WebKit: splat renders, "green leaf" and "crab stick" pins land on different, correct objects (screenshots), "keyboard" shows no match, text parity cosine > 0.99.
- Report real numbers. If something fails, say so.

## Out of scope
No deploy, no git push, no Vercel changes, no new GitHub repo. Ask first.
