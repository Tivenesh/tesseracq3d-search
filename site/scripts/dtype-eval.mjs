// Does a smaller text-model dtype pick the same regions as the Python (fp32) eval?
// Run: node --experimental-strip-types scripts/dtype-eval.mjs q8 q4
import { AutoTokenizer, CLIPTextModelWithProjection } from "@huggingface/transformers";
import { readFileSync } from "node:fs";
import { buildIndex, search } from "../src/lib/relevancy.ts";

const regions = JSON.parse(readFileSync("public/scene/regions.json", "utf8"));
const evalRes = JSON.parse(readFileSync("public/scene/eval-results.json", "utf8"));
const idx = buildIndex(regions);
const levels = regions.regions.map((r) => r.level);
const tok = await AutoTokenizer.from_pretrained(regions.model);

for (const dtype of process.argv.slice(2)) {
  const m = await CLIPTextModelWithProjection.from_pretrained(regions.model, { dtype });
  let same = 0, pass = 0;
  for (const q of evalRes.queries) {
    const { text_embeds } = await m(tok([q.query], { padding: true, truncation: true }));
    const r = search(new Float32Array(text_embeds.data), idx, levels, regions);
    const id = r.best ? regions.regions[r.best.index].id : null;
    const accepted = r.confident;
    const refAccepted = q.rel >= regions.threshold;
    const agrees = accepted === refAccepted && (!accepted || id === q.region);
    if (agrees) same++;
    if (agrees ? q.pass : false) pass++;
    if (!agrees) console.log(`  ${dtype} differs: "${q.query}" -> region ${id} rel ${r.best?.rel.toFixed(3)} (ref ${q.region} ${q.rel.toFixed(3)})`);
  }
  console.log(`${dtype}: agrees with reference on ${same}/${evalRes.queries.length}; passes kept ${pass}/${evalRes.queries.filter((q) => q.pass).length}`);
}
