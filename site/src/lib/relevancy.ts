// Query algorithm from SPEC.md. Keep in step with pipeline/eval.py.
export type View = { image: string; viewId: number; score: number };
export type Region = {
  id: number;
  level: number;
  center: [number, number, number];
  radius: number;
  embedding: string;
  views: View[];
};
export type RegionsFile = {
  sceneId: string;
  model: string;
  dim: number;
  canonical: string[];
  canonicalEmbeddings: string;
  threshold: number;
  temperature: number;
  fineDelta: number;
  fineLevel: number;
  regions: Region[];
};

export function b64ToF32(b64: string): Float32Array {
  const bin = atob(b64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return new Float32Array(buf.buffer, 0, buf.length / 4);
}

export function l2normalize(v: Float32Array): Float32Array {
  let n = 0;
  for (let i = 0; i < v.length; i++) n += v[i] * v[i];
  n = Math.sqrt(n) || 1;
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] / n;
  return out;
}

export function dot(a: Float32Array, b: Float32Array, bOff = 0): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[bOff + i];
  return s;
}

export type Index = {
  dim: number;
  regionEmb: Float32Array[]; // L2-normalized
  canonEmb: Float32Array[];
};

export function buildIndex(f: RegionsFile): Index {
  const flat = b64ToF32(f.canonicalEmbeddings);
  const canonEmb: Float32Array[] = [];
  for (let i = 0; i < f.canonical.length; i++) canonEmb.push(flat.slice(i * f.dim, (i + 1) * f.dim));
  return { dim: f.dim, regionEmb: f.regions.map((r) => b64ToF32(r.embedding)), canonEmb };
}

/** rel = min over canonical c of 1/(1+exp(T*(s_c - s))), s = cos(q, r), s_c = cos(c, r). */
export function relevancy(q: Float32Array, r: Float32Array, canon: Float32Array[], T: number): number {
  const s = dot(q, r);
  let rel = Infinity;
  for (const c of canon) {
    const v = 1 / (1 + Math.exp(T * (dot(c, r) - s)));
    if (v < rel) rel = v;
  }
  return rel;
}

export type Params = { threshold: number; temperature: number; fineDelta: number; fineLevel: number };
export type Match = { index: number; rel: number; cos: number } | null;

/** Fine-first selection: the best fineLevel region wins if within fineDelta of the global best. */
export function search(q: Float32Array, idx: Index, levels: number[], p: Params) {
  const qn = l2normalize(q);
  const ranked = idx.regionEmb.map((r, index) => ({ index, rel: relevancy(qn, r, idx.canonEmb, p.temperature) })).sort((a, b) => b.rel - a.rel);
  const g = ranked[0];
  if (!g) return { best: null as Match, ranked, confident: false };
  const f = ranked.find((x) => levels[x.index] === p.fineLevel);
  const chosen = f && f.rel >= g.rel - p.fineDelta ? f : g;
  return { best: { index: chosen.index, rel: chosen.rel, cos: dot(qn, idx.regionEmb[chosen.index]) } as Match, ranked, confident: chosen.rel >= p.threshold };
}
