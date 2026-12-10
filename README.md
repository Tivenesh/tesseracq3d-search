# Tesseracq3d Search

**Open-vocabulary search inside a 3D Gaussian-splat scan, running entirely in the browser.**

Type a phrase such as "crab stick" or "sprouts", and a pin lands on that object in a live 3D reconstruction, together with the original photos that support the match. When the phrase is not in the scene ("keyboard"), it answers *no confident match* instead of guessing.

**Live demo:** https://tesseracq3d-search.vercel.app

![Tesseracq3d Search: "green leaf" lands a pin on the sprout in a live 3D scan](docs/screenshot.png)

## How it works

```
51 photos + COLMAP poses ──► 3D regions ──► CLIP image embeddings per region   (offline, GPU, ~2.5 min)
                                                     │
query text ──► CLIP text encoder (in-browser, Web Worker) ──► relevancy vs. regions ──► pin + evidence
```

1. **3D regions.** The pipeline takes the scan's COLMAP points, maps them into the splat's coordinate frame with a fitted similarity transform, and clusters them at three scales (6 / 24 / 80 regions), from whole-bowl down to single leaf.
2. **Grounded embeddings.** For every region and every photo that observes it, the region's 2D footprint is cropped from the original image and embedded with CLIP ViT-B/16. A region's embedding is the mean of its three best-observed views. The two best crops are kept as evidence.
3. **Query time.** The browser encodes the query with the same CLIP text tower (transformers.js, fp16, cosine 1.0000 against the Python reference). It scores every region with a LERF/LangSplat-style relevancy against canonical phrases ("object", "things", "stuff", "texture") at temperature 100. A fine-first rule then prefers the most specific region, and a calibrated threshold rejects absent objects. A search takes tens of milliseconds and needs no server.
4. **Rendering.** The 72 MB PLY is converted to a 7 MB `.spz`, rendered with three.js + Spark, and animated with GSAP. The site is a static Next.js export.

## Evaluation

14 positive and 11 negative queries, split into disjoint *tune* and *held-out* phrasings. The temperature, fine-first margin, view count and threshold were chosen on the tune split only, and the held-out split was scored once. A positive counts only if the chosen region lies on the named object. Ground truth was labelled by inspecting the region crops, as documented in [`pipeline/eval-results.md`](pipeline/eval-results.md).

| split | positives correct | negatives rejected |
|---|---|---|
| tune | 5/6 | 5/5 |
| held-out | 7/8 | 6/6 |
| all | 12/14 | 11/11 |

Margin between the lowest correct positive (0.953) and the highest negative (0.802): 0.15.

**Known limitations.** "black bowl" lands on salmon: the bowl's rim is thin in most crops. "imitation crab" falls below the threshold. With one scene and 25 queries, these numbers show the method works; they are not a benchmark. A quantized (q8) text model was tested to cut the 127 MB download, but it changed 8 of 25 decisions, so fp16 is kept, and the example searches use precomputed embeddings.

## Repository

| path | what |
|---|---|
| `pipeline/` | Offline Python: scan fetch + SHA256 check, COLMAP reader, region building, CLIP embedding, evaluation |
| `site/` | Next.js (static export), three.js + Spark viewer, GSAP motion, transformers.js worker, relevancy scorer + unit tests |
| `SPEC.md` | The design contract both halves follow |

### Run it

```powershell
# offline pipeline (Python 3.13, torch with CUDA, transformers, scikit-learn, huggingface_hub)
python -B pipeline/fetch_scene.py
python -B pipeline/build_regions.py
python -B pipeline/eval.py

# site (Node 22)
cd site
npm ci
npm run build
npm run serve   # http://localhost:4173
```

## Credits

Scan: "chili-salmon-bowl" by Charin Rungchaowarat ([promc/reconstruction-scenes](https://huggingface.co/datasets/promc/reconstruction-scenes)), CC0-1.0. Model: OpenAI CLIP ViT-B/16 (MIT), via Xenova's ONNX export. Built by Tivenesh at Tesseracq Labs.
