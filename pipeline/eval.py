"""Held-out eval of the browser query algorithm (same maths as site). Run from tesseracq3d/: python -B pipeline/eval.py"""
import json
import os
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import *  # noqa

# (query, set, object label or None for negative, how_labelled note)
HOW = {"table": "regions whose best crop is mostly wood table (incl. shadow on table)",
       "bowl": "regions whose best crop is mostly the black bowl",
       "crab": "regions whose best crop is mostly the orange crab-stick",
       "leaf": "regions whose best crop is mostly green leaf / sprout",
       "salmon": "regions whose best crop is mostly salmon cubes",
       "sauce": "regions whose best crop is mostly the red/orange sauce with chili flakes"}
Q = [
    ("green leaf", "tune", "leaf"), ("crab stick", "tune", "crab"), ("wooden table", "tune", "table"),
    ("salmon", "tune", "salmon"), ("raw salmon cubes", "tune", "salmon"), ("imitation crab", "tune", "crab"),
    ("keyboard", "tune", None), ("car", "tune", None), ("spoon", "tune", None), ("chopsticks", "tune", None),
    ("smartphone", "tune", None),
    ("black bowl", "held-out", "bowl"), ("chili sauce", "held-out", "sauce"), ("microgreens", "held-out", "leaf"),
    ("sprouts", "held-out", "leaf"), ("wood surface", "held-out", "table"), ("fish", "held-out", "salmon"),
    ("sweet chili oil", "held-out", "sauce"), ("orange crab sticks", "held-out", "crab"),
    ("laptop", "held-out", None), ("cat", "held-out", None), ("coffee cup", "held-out", None),
    ("banana", "held-out", None), ("dog", "held-out", None), ("bicycle", "held-out", None),
]
PARITY = ["green leaf", "crab stick", "salmon", "wooden table", "keyboard"]


def transfer_labels(regions):
    """Region -> object labels by majority (>=60%) of its COLMAP points carrying the object's hand label
    (point labels frozen from the visually labelled baseline level-2 regions, see labels.py/point_labels.json)."""
    rp = json.loads((HERE / "region-points.json").read_text())
    pl = {k: set(v) for k, v in json.loads((HERE / "point_labels.json").read_text()).items()}
    out = {k: set() for k in pl}
    for r in regions:
        pts = rp[str(r["id"])]
        for obj, s in pl.items():
            if sum(p in s for p in pts) / len(pts) >= 0.6:
                out[obj].add(r["id"])
    return out


def choose_threshold(rows):
    """Maximise balanced accuracy on tune queries; among ties take the middle of the best plateau."""
    cands = sorted(set(r["rel"] for r in rows))
    cands = [(a + b) / 2 for a, b in zip(cands, cands[1:])] + [cands[0] - 1e-4, cands[-1] + 1e-4]
    def score(t):
        pos = [r for r in rows if r["kind"] == "positive"]; neg = [r for r in rows if r["kind"] == "negative"]
        return (np.mean([r["hit"] and r["rel"] >= t for r in pos]) + np.mean([r["rel"] < t for r in neg])) / 2
    sc = [(score(t), t) for t in sorted(cands)]
    best = max(s for s, _ in sc)
    ts = [t for s, t in sc if s >= best - 1e-9]
    return float(np.median(ts)), best


def main():
    doc = json.loads((OUT / "regions.json").read_text())
    R = doc["regions"]
    emb = np.stack([unb64(r["embedding"], (512,)) for r in R])
    canon = unb64(doc["canonicalEmbeddings"], (4, 512))
    ids = [r["id"] for r in R]
    LABELS = transfer_labels(R)
    print({k: len(v) for k, v in LABELS.items()})
    model, proc = load_clip()
    qs = [q[0] for q in Q]
    t0 = time.time()
    qe = embed_texts(model, proc, qs)
    levels = np.array([r["level"] for r in R])
    S = {}  # (T) -> list of rel arrays

    def run(T, delta):
        rows = []
        for (q, split, obj), e_ in zip(Q, qe):
            rel = relevancy(e_, emb, canon, T)
            top = np.argsort(-rel)[:3]
            b = pick_region(rel, levels, delta); rid = ids[b]
            hit = obj is not None and rid in LABELS[obj]
            rows.append({"query": q, "set": split, "kind": "positive" if obj else "negative",
                         "expected": (f"object '{obj}': {len(LABELS[obj])} labelled regions" if obj else "no such object in scene"),
                         "rel": round(float(rel[b]), 4), "region": rid, "level": R[b]["level"],
                         "hit": bool(hit), "top3": [[ids[i], round(float(rel[i]), 4)] for i in top],
                         "how_labelled": HOW[obj] if obj else "negative: object absent from all 51 photos (checked contact sheets)"})
        return rows

    # grid on the TUNE split only: temperature x fine-first delta (None = off)
    grid = []
    for T in (1, 10, 25, 50, 100):
        for delta in (None, 0.0, 0.02, 0.05, 0.1, 0.2, 0.3, 0.5):
            tr = [r for r in run(T, delta) if r["set"] == "tune"]
            thr_, bal_ = choose_threshold(tr)
            pos_ok = [r["rel"] for r in tr if r["kind"] == "positive" and r["hit"]]
            neg = [r["rel"] for r in tr if r["kind"] == "negative"]
            margin = (min(pos_ok) - max(neg)) if pos_ok else -1
            grid.append((bal_, sum(r["hit"] for r in tr), margin, T, delta, thr_))
    grid.sort(key=lambda g: (g[0], g[1], g[2]), reverse=True)
    print("tune grid top5 (bal_acc, raw_hits, margin, T, delta, thr):")
    for g in grid[:5]: print("  ", g)
    _, _, _, T_best, delta_best, _ = grid[0]
    rows = run(T_best, delta_best)
    tune = [r for r in rows if r["set"] == "tune"]
    thr, bal = choose_threshold(tune)
    for r in rows:
        r["pass"] = bool((r["hit"] and r["rel"] >= thr) if r["kind"] == "positive" else r["rel"] < thr)
    pos_pass = [r["rel"] for r in rows if r["kind"] == "positive" and r["pass"]]
    negs = [r["rel"] for r in rows if r["kind"] == "negative"]
    pos_hit = [r["rel"] for r in rows if r["kind"] == "positive" and r["hit"]]

    def stats(sub):
        p = [r for r in sub if r["kind"] == "positive"]; n = [r for r in sub if r["kind"] == "negative"]
        return {"positives_top1_raw": f"{sum(r['hit'] for r in p)}/{len(p)}",
                "positives_pass": f"{sum(r['pass'] for r in p)}/{len(p)}",
                "negatives_rejected": f"{sum(r['pass'] for r in n)}/{len(n)}"}
    summ = {"threshold_chosen_on": "tune split only", "tune_balanced_accuracy": round(bal, 3)}
    for name, sub in (("tune", tune), ("held_out", [r for r in rows if r["set"] == "held-out"]), ("all", rows)):
        for k, v in stats(sub).items():
            summ[f"{name}_{k}"] = v
    summ["temperature"] = T_best; summ["fineDelta"] = delta_best
    summ["lowest_hit_positive_rel"] = min(pos_hit) if pos_hit else None
    summ["highest_negative_rel"] = max(negs)
    summ["threshold_margin_low_hit_pos_minus_high_neg"] = round(min(pos_hit) - max(negs), 4) if pos_hit else None
    summ["positives_top1"] = summ["held_out_positives_pass"]
    summ["negatives_rejected"] = summ["held_out_negatives_rejected"]
    summ["text_embed_plus_score_ms_per_query"] = round((time.time() - t0) / len(Q) * 1000, 1)
    res = {"threshold": round(thr, 4), "summary": summ, "queries": rows,
           "regions": len(R), "model": MODEL}
    for p in (HERE / "eval-results.json", OUT / "eval-results.json"):
        p.write_text(json.dumps(res, indent=1))
    doc["threshold"] = round(thr, 4); doc["temperature"] = T_best
    doc["fineDelta"] = delta_best; doc["fineLevel"] = int(levels.max()); doc["topViews"] = int(os.environ.get("T3D_TOP", "3"))
    (OUT / "regions.json").write_text(json.dumps(doc, separators=(",", ":")))

    pe = embed_texts(model, proc, PARITY)
    (HERE / "text-parity.json").write_text(json.dumps(
        {"model": MODEL, "browserModel": BROWSER_MODEL, "dim": 512,
         "queries": [{"query": q, "embedding": [round(float(x), 6) for x in e]} for q, e in zip(PARITY, pe)]}))
    shutil_copy = (HERE / "text-parity.json").read_bytes()
    (OUT / "text-parity.json").write_bytes(shutil_copy)

    md = ["# Eval results", "", f"Model `{MODEL}`, {len(R)} regions, threshold **{thr:.4f}** (chosen on the tune split only, max balanced accuracy {bal:.3f}).",
          "", "Hit rule: the top-1 region (max relevancy) is a hit when its id is in the labelled set for that object. Labelling: I viewed the best crop of every "
          "level-2 region (contact sheets of crops/) and tagged a region with an object only if that object fills the majority of the crop (`pipeline/labels.py`). "
          "Tags were frozen as COLMAP point sets (`point_labels.json`); for any clustering a region counts as 'on' an object if >=60% of its points carry that tag, "
          "so coarse mixed regions (whole bowl) never count as a hit. `pass` for a positive = hit AND rel >= threshold; for a negative = rel < threshold. "
          "Tune and held-out queries are disjoint phrasings; the threshold was chosen on tune only. Temperature and fine-first delta were chosen by grid search on the tune split only (see summary). Earlier k-sweeps (12/40/120, 8/30/150) gave no real gain.", "",
          "| split | positives raw top-1 | positives pass | negatives rejected |", "|---|---|---|---|"]
    for name in ("tune", "held_out", "all"):
        md.append(f"| {name} | {summ[name+'_positives_top1_raw']} | {summ[name+'_positives_pass']} | {summ[name+'_negatives_rejected']} |")
    md += ["", "| query | set | kind | rel | region (level) | pass | how labelled |", "|---|---|---|---|---|---|---|"]
    for r in rows:
        md.append(f"| {r['query']} | {r['set']} | {r['kind']} | {r['rel']:.4f} | {r['region']} (L{r['level']}) | {'yes' if r['pass'] else 'NO'} | {r['how_labelled']} |")
    (HERE / "eval-results.md").write_text("\n".join(md) + "\n")
    print("\n".join(md))


if __name__ == "__main__":
    main()
