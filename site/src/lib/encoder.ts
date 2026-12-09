export type EncoderState = { status: "idle" | "loading" | "ready" | "error"; loaded: number; total: number };

export class TextEncoder {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: { embedding: Float32Array; ms: number }) => void; reject: (e: Error) => void }>();
  state: EncoderState = { status: "idle", loaded: 0, total: 0 };
  constructor(private onState: (s: EncoderState) => void) {}

  private set(s: Partial<EncoderState>) {
    this.state = { ...this.state, ...s };
    this.onState(this.state);
  }

  load() {
    if (this.worker) return;
    this.set({ status: "loading" });
    const w = new Worker(new URL("../workers/text-encoder.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === "progress") this.set({ loaded: m.loaded, total: m.total });
      else if (m.type === "ready") this.set({ status: "ready" });
      else if (m.type === "result") {
        this.pending.get(m.id)?.resolve({ embedding: m.embedding, ms: m.ms });
        this.pending.delete(m.id);
      } else if (m.type === "error") {
        this.set({ status: "error" });
        const p = this.pending.get(m.id);
        if (p) {
          p.reject(new Error(m.message));
          this.pending.delete(m.id);
        }
      }
    };
    this.worker = w;
    w.postMessage({ type: "load" });
  }

  encode(text: string) {
    this.load();
    const id = this.nextId++;
    return new Promise<{ embedding: Float32Array; ms: number }>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker!.postMessage({ type: "encode", id, text });
    });
  }

  dispose() {
    this.worker?.terminate();
    this.worker = null;
  }
}
