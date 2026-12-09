"""Shared helpers: paths, COLMAP loading, PLY frame check, CLIP loading."""
import base64
import json
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
T3D = HERE.parent
SCENE_ID = "chili-salmon-bowl"
SCENE = HERE / "scene"  # alignment.json + pinned manifest
DATA = HERE / "data" / SCENE_ID  # filled by fetch_scene.py
PLY = DATA / "gsplat" / f"{SCENE_ID}.ply"
OUT = T3D / "site" / "public" / "scene"
MODEL = "openai/clip-vit-base-patch16"
BROWSER_MODEL = "Xenova/clip-vit-base-patch16"
CANONICAL = ["object", "things", "stuff", "texture"]


def alignment_helpers():
    import colmap
    from types import SimpleNamespace
    return SimpleNamespace(load_colmap=lambda: colmap.load_colmap(DATA), project=colmap.project)


def load_transform():
    """alignment.json 'matrix_row_major' maps COLMAP -> PLY (geometry.py: ply = M @ [colmap_xyz, 1])."""
    return np.array(json.loads((SCENE / "alignment.json").read_text())["matrix_row_major"], dtype=float)


def read_ply_xyz(path=PLY):
    with open(path, "rb") as f:
        header = b""
        while not header.endswith(b"end_header\n"):
            header += f.readline()
        props = [l.split()[2] for l in header.decode().splitlines() if l.startswith("property")]
        n = int([l for l in header.decode().splitlines() if l.startswith("element vertex")][0].split()[2])
        data = np.fromfile(f, dtype="<f4", count=n * len(props)).reshape(n, len(props))
    return data[:, :3].astype(np.float64)


def b64(a):
    return base64.b64encode(np.ascontiguousarray(a, dtype="<f4").tobytes()).decode()


def unb64(s, shape):
    return np.frombuffer(base64.b64decode(s), dtype="<f4").reshape(shape)


def load_clip(device="cuda"):
    import torch
    from transformers import CLIPModel, CLIPProcessor
    model = CLIPModel.from_pretrained(MODEL).to(device).eval()
    proc = CLIPProcessor.from_pretrained(MODEL)
    return model, proc


def _feat(out):
    # transformers 5 may return a model output object rather than a tensor
    return out if hasattr(out, "norm") else getattr(out, "pooler_output", out)


def embed_images(model, proc, pil_images, device="cuda", batch=64):
    import torch
    outs = []
    for i in range(0, len(pil_images), batch):
        px = proc(images=pil_images[i:i + batch], return_tensors="pt")["pixel_values"].to(device)
        with torch.no_grad():
            f = _feat(model.get_image_features(pixel_values=px))
        outs.append(torch.nn.functional.normalize(f.float(), dim=-1).cpu().numpy())
    return np.concatenate(outs)


def embed_texts(model, proc, texts, device="cuda"):
    import torch
    tok = proc.tokenizer(texts, padding="max_length", max_length=77, truncation=True, return_tensors="pt").to(device)
    with torch.no_grad():
        f = _feat(model.get_text_features(**tok))
    return torch.nn.functional.normalize(f.float(), dim=-1).cpu().numpy()


def relevancy(q, regions, canon, T=1.0):
    """LangSplat relevancy with temperature. q:(512,), regions:(N,512), canon:(C,512) -> (N,)
    rel = min_c exp(T*s) / (exp(T*s) + exp(T*s_c)) = min_c sigmoid(T*(s - s_c))"""
    s = (regions @ q)[:, None]
    c = regions @ canon.T
    return np.min(1 / (1 + np.exp(T * (c - s))), axis=1)


def pick_region(rel, levels, fine_delta):
    """Fine-first rule: best region of the finest level wins if its rel >= global best - fine_delta."""
    g = int(np.argmax(rel))
    if fine_delta is None:
        return g
    fine = np.where(levels == levels.max())[0]
    f = int(fine[np.argmax(rel[fine])])
    return f if rel[f] >= rel[g] - fine_delta else g
