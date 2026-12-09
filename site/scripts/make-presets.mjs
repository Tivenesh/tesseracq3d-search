// Precompute the CLIP text embedding of every example chip, so a chip click needs no model.
// Same model and dtype as the browser worker (Xenova/clip-vit-base-patch16, fp16). Run: node scripts/make-presets.mjs
import { AutoTokenizer, CLIPTextModelWithProjection } from "@huggingface/transformers";
import { readFileSync, writeFileSync } from "node:fs";

const MODEL = "Xenova/clip-vit-base-patch16";
const CHIPS = JSON.parse(readFileSync("src/lib/chips.json", "utf8")); // the Hero chips, one source of truth

const regions = JSON.parse(readFileSync("public/scene/regions.json", "utf8"));
if (regions.model !== MODEL) throw new Error(`regions.json was built with ${regions.model}, not ${MODEL}`);
const tok = await AutoTokenizer.from_pretrained(MODEL);
const model = await CLIPTextModelWithProjection.from_pretrained(MODEL, { dtype: "fp16" });

const parity = JSON.parse(readFileSync("public/scene/text-parity.json", "utf8"));
const presets = {};
for (const text of CHIPS) {
  const { text_embeds } = await model(tok([text], { padding: true, truncation: true }));
  const v = Float32Array.from(text_embeds.data);
  // stored L2-normalised (search() normalises again, harmless) as base64 float32, 512 dims
  let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n);
  const u = v.map((x) => x / n);
  presets[text] = Buffer.from(u.buffer).toString("base64");
  const ref = parity.queries.find((q) => q.query === text);
  if (ref) {
    let d = 0, nb = 0; for (let i = 0; i < u.length; i++) { d += u[i] * ref.embedding[i]; nb += ref.embedding[i] ** 2; }
    console.log(`${text}: cos vs python fp32 = ${(d / Math.sqrt(nb)).toFixed(5)}`);
  }
}
writeFileSync("public/scene/presets.json", JSON.stringify({ model: MODEL, dtype: "fp16", dim: 512, presets }));
console.log("wrote public/scene/presets.json", Object.keys(presets).length, "presets");
