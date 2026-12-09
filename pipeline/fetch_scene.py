"""Download the pinned CC0 scan (promc/reconstruction-scenes) into pipeline/data and verify SHA256."""
import hashlib
import json
from pathlib import Path

from huggingface_hub import hf_hub_download

HERE = Path(__file__).resolve().parent
OUT = HERE / "data"


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    m = json.loads((HERE / "scene" / "manifest.json").read_text())
    for entry in m["files"]:
        target = OUT / entry["path"]
        if not (target.exists() and sha256(target) == entry["sha256"]):
            hf_hub_download(m["repository"], entry["path"], repo_type="dataset",
                            revision=m["revision"], local_dir=OUT, token=False)
        if sha256(target) != entry["sha256"]:
            raise SystemExit(f"SHA256 mismatch: {entry['path']}")
    print(f"{len(m['files'])} files verified in {OUT}")


if __name__ == "__main__":
    main()
