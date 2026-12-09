"""Minimal COLMAP binary reader and SIMPLE_RADIAL/PINHOLE projection."""
import struct
from pathlib import Path

import numpy as np


def _read(stream, fmt):
    size = struct.calcsize("<" + fmt)
    data = stream.read(size)
    if len(data) != size:
        raise ValueError("Truncated COLMAP binary")
    return struct.unpack("<" + fmt, data)


def _rotation(q):
    w, x, y, z = q
    return np.array([[1-2*y*y-2*z*z, 2*x*y-2*w*z, 2*x*z+2*w*y],
                     [2*x*y+2*w*z, 1-2*x*x-2*z*z, 2*y*z-2*w*x],
                     [2*x*z-2*w*y, 2*y*z+2*w*x, 1-2*x*x-2*y*y]])


def load_colmap(data: Path):
    cameras, images, points = {}, {}, {}
    with (data / "cameras.bin").open("rb") as s:
        for _ in range(_read(s, "Q")[0]):
            cid, model, w, h = _read(s, "iiQQ")
            if model not in (1, 2):
                raise ValueError(f"Unsupported COLMAP camera model {model}")
            cameras[cid] = {"width": w, "height": h, "params": _read(s, "dddd"),
                            "model": "PINHOLE" if model == 1 else "SIMPLE_RADIAL"}
    with (data / "images.bin").open("rb") as s:
        for _ in range(_read(s, "Q")[0]):
            v = _read(s, "idddddddi")
            name = bytearray()
            while (b := s.read(1)) != b"\0":
                if not b:
                    raise ValueError("Truncated COLMAP image name")
                name.extend(b)
            n = _read(s, "Q")[0]
            obs = np.frombuffer(s.read(n * 24), dtype=[("xy", "<f8", 2), ("point", "<i8")]).copy()
            images[v[0]] = {"name": name.decode(), "camera": v[8], "R": _rotation(v[1:5]),
                            "t": np.array(v[5:8]), "observations": obs}
    with (data / "points3D.bin").open("rb") as s:
        for _ in range(_read(s, "Q")[0]):
            v = _read(s, "QdddBBBd")
            n = _read(s, "Q")[0]
            tracks = np.frombuffer(s.read(n * 8), dtype="<i4").reshape(-1, 2).copy()
            points[v[0]] = {"xyz": np.array(v[1:4]), "rgb": v[4:7], "error": v[7], "tracks": tracks}
    return cameras, images, points


def project(camera, image, xyz):
    cam = image["R"] @ xyz + image["t"]
    if camera["model"] == "SIMPLE_RADIAL":
        fx, cx, cy, k = camera["params"]
        fy = fx
        radial = 1 + k * np.sum((cam[:2] / cam[2]) ** 2)
    else:
        fx, fy, cx, cy = camera["params"]
        radial = 1
    if cam[2] <= 0:
        raise ValueError("Point is behind calibrated camera")
    return np.array([fx * radial * cam[0] / cam[2] + cx, fy * radial * cam[1] / cam[2] + cy])
