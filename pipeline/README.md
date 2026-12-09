# Pipeline

Offline build of `site/public/scene/regions.json` + `crops/` from the COLMAP reconstruction, plus a held-out eval of the browser query algorithm.

Run from `tesseracq3d/` (about 70 s for the build on the RTX 5060, plus about 20 s eval):

    python -B pipeline/build_regions.py
    python -B pipeline/eval.py

Steps: COLMAP points (reproj error < 1.5, track >= 3) -> PLY frame via `alignment.json` (checked against PLY xyz bounds, printed) -> k-means on xyz + weighted color at k = 6/24/80 (clusters < 15 points dropped) -> per view with >= 8 observed points, a square padded crop (15%, min 96 px) from the original JPEG -> `openai/clip-vit-base-patch16` image features (L2-normalised) -> region embedding = normalised mean of the 3 views with most observed points; 2 best crops saved at 256 px. Canonical-phrase embeddings from the text tower. `eval.py` writes `eval-results.{md,json}`, `text-parity.json` (also copied to `site/public/scene/`), picks the threshold on the tune split, and writes it into `regions.json`.

`labels.py` / `point_labels.json`: hand labels made by viewing crops. First run `python -B pipeline/fetch_scene.py` (downloads the pinned 211 MB CC0 scan to `pipeline/data/`, SHA256-checked). Needs the CLIP weights in the HF cache (`pytorch_model.bin`, no safetensors upstream; set `HF_HUB_OFFLINE=1` once cached).

Final algorithm (see SPEC.md): region embedding = mean of top 3 views; rel with temperature T=100; fine-first rule (level-2 region wins if within fineDelta=0.2 of the global best); threshold 0.859. T, fineDelta, top-views and threshold were chosen on the tune split only.

Results (110 regions): positives top-1 pass 12/14 overall (tune 5/6, held-out 7/8); negatives rejected 11/11. Lowest hit-positive rel 0.953 vs highest negative rel 0.802 (margin 0.15). See `eval-results.md` for failures.
