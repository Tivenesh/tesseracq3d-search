/// <reference lib="webworker" />
// CLIP text tower in a Web Worker (transformers.js, WASM; quantized). Weights are cached by the browser Cache API.
import { AutoTokenizer, CLIPTextModelWithProjection, env } from "@huggingface/transformers";

const MODEL = "Xenova/clip-vit-base-patch16";
env.allowLocalModels = false;

type Req = { type: "load" } | { type: "encode"; id: number; text: string };
let ready: Promise<{ tok: Awaited<ReturnType<typeof AutoTokenizer.from_pretrained>>; model: CLIPTextModelWithProjection }> | null = null;

function load() {
  if (!ready) {
    const files = new Map<string, { loaded: number; total: number }>();
    const progress_callback = (p: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status === "progress" && p.file && p.total) {
        files.set(p.file, { loaded: p.loaded ?? 0, total: p.total });
        let l = 0, t = 0;
        files.forEach((f) => ((l += f.loaded), (t += f.total)));
        postMessage({ type: "progress", loaded: l, total: t });
      }
    };
    ready = (async () => {
      const tok = await AutoTokenizer.from_pretrained(MODEL, { progress_callback });
      const model = await CLIPTextModelWithProjection.from_pretrained(MODEL, { dtype: "fp16", device: "wasm", progress_callback });
      postMessage({ type: "ready" });
      return { tok, model };
    })();
  }
  return ready;
}

self.onmessage = async (e: MessageEvent<Req>) => {
  try {
    if (e.data.type === "load") {
      await load();
    } else {
      const { tok, model } = await load();
      const t0 = performance.now();
      const inputs = tok([e.data.text], { padding: true, truncation: true });
      const { text_embeds } = await model(inputs);
      const emb = new Float32Array(text_embeds.data as Float32Array);
      postMessage({ type: "result", id: e.data.id, embedding: emb, ms: performance.now() - t0 }, [emb.buffer]);
    }
  } catch (err) {
    postMessage({ type: "error", id: e.data.type === "encode" ? e.data.id : -1, message: String(err) });
  }
};
