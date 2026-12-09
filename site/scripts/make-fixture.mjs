// Dev-only fixture with random embeddings. Real data: public/scene/regions.json (pipeline).
import { writeFileSync } from "node:fs";
let s = 12345;
const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) - 0.5;
const unit = (n) => { const v = Float32Array.from({ length: n }, rnd); const m = Math.hypot(...v); return v.map((x) => x / m); };
const b64 = (f) => Buffer.from(f.buffer).toString("base64");
const dim = 512;
const canon = new Float32Array(4 * dim);
for (let i = 0; i < 4; i++) canon.set(unit(dim), i * dim);
const regions = Array.from({ length: 6 }, (_, id) => ({
  id, level: id < 2 ? 0 : 1, center: [rnd() * 0.4, rnd() * 0.4, rnd() * 0.4], radius: 0.1 + Math.abs(rnd()) * 0.2,
  embedding: b64(unit(dim)), views: [{ image: "crops/r0-v0.jpg", viewId: 0, score: 0.3 }],
}));
writeFileSync("src/fixtures/regions.fixture.json", JSON.stringify({
  sceneId: "chili-salmon-bowl", model: "Xenova/clip-vit-base-patch16", dim, canonical: ["object", "things", "stuff", "texture"],
  canonicalEmbeddings: b64(canon), threshold: 0.0, temperature: 100, fineDelta: 0.2, fineLevel: 2, regions,
}));
writeFileSync("src/fixtures/eval-results.fixture.json", JSON.stringify({
  note: "fixture", threshold: 0, positives: { hit: 0, total: 0 }, negatives: { rejected: 0, total: 0 }, rows: [],
}, null, 1));
