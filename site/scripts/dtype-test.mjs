import { AutoTokenizer, CLIPTextModelWithProjection } from "@huggingface/transformers";
import { readFileSync } from "node:fs";
const par = JSON.parse(readFileSync("public/scene/text-parity.json", "utf8"));
const tok = await AutoTokenizer.from_pretrained("Xenova/clip-vit-base-patch16");
for (const dtype of process.argv.slice(2)) {
  try {
    const m = await CLIPTextModelWithProjection.from_pretrained("Xenova/clip-vit-base-patch16", { dtype });
    const out = [];
    for (const q of par.queries) {
      const { text_embeds } = await m(tok([q.query], { padding: true, truncation: true }));
      const a = text_embeds.data, b = q.embedding; let d = 0, na = 0, nb = 0;
      for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] ** 2; nb += b[i] ** 2; }
      out.push((d / Math.sqrt(na * nb)).toFixed(4));
    }
    console.log(dtype, out.join(" "));
  } catch (e) { console.log(dtype, "ERR", String(e).slice(0, 100)); }
}
