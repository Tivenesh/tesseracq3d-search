"""Offline pipeline: COLMAP points -> multiscale regions -> CLIP crop embeddings -> regions.json + crops/.

Run from tesseracq3d/:  python -B pipeline/build_regions.py
"""
import json
import shutil
import sys
import time
from collections import defaultdict

import numpy as np
from PIL import Image
from sklearn.cluster import KMeans

sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parent))
from common import *  # noqa

import os
LEVELS = [int(v) for v in os.environ.get("T3D_LEVELS", "6,24,80").split(",")]
COLOR_W = 0.5          # weight of RGB (0..1, scaled by xyz std) added to the clustering feature
MIN_POINTS = 15
MIN_OBS = 8            # observed points a view needs to count for a region
PAD = 0.15
MIN_CROP = 96
TOP_VIEWS = int(os.environ.get("T3D_TOP", "3"))
SAVE_CROPS = 2
CROP_PX = 256
SEED = 0


def square_box(xy, w, h):
    """Padded (15%, min 96px) square crop box around observations, shifted/clamped inside the image."""
    lo, hi = xy.min(0), xy.max(0)
    side = max(hi[0] - lo[0], hi[1] - lo[1]) * (1 + 2 * PAD)
    side = min(max(side, MIN_CROP), min(w, h))
    cx, cy = (lo + hi) / 2
    x0 = min(max(cx - side / 2, 0), w - side)
    y0 = min(max(cy - side / 2, 0), h - side)
    return int(x0), int(y0), int(x0 + side), int(y0 + side)


def main():
    t0 = time.time()
    h = alignment_helpers()
    cameras, images, points = h.load_colmap()
    M = load_transform()

    # --- 1. points, transformed COLMAP -> PLY frame, with sanity check against PLY bounds
    pids = np.array([k for k, p in points.items() if p["error"] < 1.5 and len(p["tracks"]) >= 3])
    xyz_c = np.array([points[k]["xyz"] for k in pids])
    rgb = np.array([points[k]["rgb"] for k in pids], float) / 255
    xyz = xyz_c @ M[:3, :3].T + M[:3, 3]
    ply = read_ply_xyz()
    lo, hi = ply.min(0), ply.max(0)
    inside = np.all((xyz >= lo) & (xyz <= hi), 1)
    print(f"TRANSFORM CHECK (COLMAP->PLY, ply = M @ [xyz,1]):")
    print(f"  PLY xyz bounds   min {np.round(lo, 2)}  max {np.round(hi, 2)}  ({len(ply)} splats)")
    print(f"  COLMAP pts in PLY frame: min {np.round(xyz.min(0), 2)} max {np.round(xyz.max(0), 2)}")
    print(f"  inside PLY bounds: {inside.sum()}/{len(xyz)} = {inside.mean():.4f}")
    keep = inside
    pids, xyz, rgb = pids[keep], xyz[keep], rgb[keep]
    print(f"  kept {len(pids)} points inside PLY bounds")

    # --- 2. multiscale k-means on xyz + weighted color
    feat = np.hstack([xyz, COLOR_W * rgb * xyz.std()])
    regions = []  # dict(level, pts(index array into pids))
    for lvl, k in enumerate(LEVELS):
        lab = KMeans(k, n_init=4, random_state=SEED).fit_predict(feat)
        n = 0
        for c in range(k):
            idx = np.where(lab == c)[0]
            if len(idx) < MIN_POINTS:
                continue
            regions.append({"level": lvl, "idx": idx})
            n += 1
        print(f"  level {lvl}: k={k} -> {n} regions")
    for i, r in enumerate(regions):
        r["id"] = i
        p = xyz[r["idx"]]
        r["center"] = np.median(p, 0)
        d = np.linalg.norm(p - r["center"], axis=1)
        r["radius"] = float(np.percentile(d, 90))

    # --- 3. per-view observations of each region
    pid_to_ridx = defaultdict(list)
    for r in regions:
        for j in r["idx"]:
            pid_to_ridx[int(pids[j])].append(r["id"])
    obs = defaultdict(lambda: defaultdict(list))  # image_id -> region id -> [xy]
    for pid, rids in pid_to_ridx.items():
        for image_id, pt2d in points[pid]["tracks"]:
            xy = images[int(image_id)]["observations"][int(pt2d)]["xy"]
            for rid in rids:
                obs[int(image_id)][rid].append(xy)

    model, proc = load_clip()
    print(f"loaded {MODEL} on cuda  ({time.time()-t0:.0f}s)")
    crops = defaultdict(list)  # rid -> list of dict(view, count, emb, pil256)
    for image_id in sorted(obs):
        todo = {rid: np.array(v) for rid, v in obs[image_id].items() if len(v) >= MIN_OBS}
        if not todo:
            continue
        cam = cameras[images[image_id]["camera"]]
        with Image.open(DATA / "images" / images[image_id]["name"]) as im:
            im = im.convert("RGB")
            assert im.size == (cam["width"], cam["height"])
            rids = list(todo)
            pil = [im.crop(square_box(todo[rid], *im.size)) for rid in rids]
        small = [p.resize((CROP_PX, CROP_PX), Image.LANCZOS) for p in pil]
        embs = embed_images(model, proc, pil)
        for rid, e, s in zip(rids, embs, small):
            crops[rid].append({"view": image_id, "count": len(todo[rid]), "emb": e, "img": s})
    print(f"embedded crops: {sum(len(v) for v in crops.values())} ({time.time()-t0:.0f}s)")

    # --- 4. region embeddings, outputs
    out_crops = OUT / "crops"
    if out_crops.exists():
        shutil.rmtree(out_crops)
    out_crops.mkdir(parents=True, exist_ok=True)
    out_regions = []
    for r in regions:
        cs = sorted(crops.get(r["id"], []), key=lambda c: -c["count"])
        if not cs:
            continue
        top = cs[:TOP_VIEWS]
        e = np.mean([c["emb"] for c in top], 0)
        e /= np.linalg.norm(e)
        views = []
        for c in top[:SAVE_CROPS]:
            name = f"crops/r{r['id']}-v{c['view']}.jpg"
            c["img"].save(OUT / name, quality=80, optimize=True)
            views.append({"image": name, "viewId": int(c["view"]), "score": round(float(c["emb"] @ e), 4)})
        out_regions.append({"id": r["id"], "level": r["level"], "center": [round(float(v), 5) for v in r["center"]],
                            "radius": round(r["radius"], 5), "points": int(len(r["idx"])),
                            "embedding": b64(e), "views": views})
    # region -> COLMAP point ids, used by eval.py to transfer hand labels to any clustering
    (HERE / "region-points.json").write_text(json.dumps({str(r["id"]): [int(pids[j]) for j in r["idx"]] for r in regions}))
    canon = embed_texts(model, proc, CANONICAL)
    doc = {"sceneId": SCENE_ID, "model": BROWSER_MODEL, "dim": 512, "canonical": CANONICAL,
           "canonicalEmbeddings": b64(canon), "threshold": 0.0, "regions": out_regions}
    old = OUT / "regions.json"
    if old.exists():  # keep previously tuned threshold (eval.py rewrites it)
        try:
            doc["threshold"] = json.loads(old.read_text())["threshold"]
        except Exception:
            pass
    old.write_text(json.dumps(doc, separators=(",", ":")))
    sz = sum(f.stat().st_size for f in out_crops.glob("*.jpg"))
    counts = {l: sum(1 for r in out_regions if r["level"] == l) for l in range(len(LEVELS))}
    print(f"regions per level: {counts}; total {len(out_regions)}")
    print(f"crops: {len(list(out_crops.glob('*.jpg')))} files, {sz/1e6:.2f} MB; regions.json {old.stat().st_size/1e3:.0f} KB")
    print(f"done in {time.time()-t0:.0f}s")


if __name__ == "__main__":
    main()
