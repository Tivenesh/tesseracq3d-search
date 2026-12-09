import { describe, expect, it } from "vitest";
import { buildIndex, l2normalize, relevancy, search, type RegionsFile } from "./relevancy";

const b64 = (v: number[]) => Buffer.from(new Float32Array(v).buffer).toString("base64");
const unit = (v: number[]) => Array.from(l2normalize(new Float32Array(v)));
const P = { threshold: 0.6, temperature: 100, fineDelta: 0.2, fineLevel: 2 };

describe("relevancy", () => {
  it("is 0.5 when the query and a canonical word are equally close to the region", () => {
    const r = l2normalize(new Float32Array([1, 0]));
    expect(relevancy(r, r, [r], 100)).toBeCloseTo(0.5, 10);
  });
  it("matches 1/(1+exp(T*(s_c - s))) and takes the min over canonicals", () => {
    const q = l2normalize(new Float32Array([1, 1, 0]));
    const r = l2normalize(new Float32Array([1, 0, 0]));
    const c1 = l2normalize(new Float32Array([0, 1, 0]));
    const c2 = l2normalize(new Float32Array([1, 0.2, 0]));
    const s = Math.SQRT1_2, T = 50;
    const f = (cs: number) => 1 / (1 + Math.exp(T * (cs - s)));
    expect(relevancy(q, r, [c1, c2], T)).toBeCloseTo(Math.min(f(0), f(1 / Math.hypot(1, 0.2))), 8);
  });
});

describe("search", () => {
  const file = (): [ReturnType<typeof buildIndex>, number[]] => {
    const f: RegionsFile = {
      sceneId: "t", model: "m", dim: 3, canonical: ["a"], canonicalEmbeddings: b64(unit([0, 0, 1])), ...P,
      regions: [
        { id: 0, level: 0, center: [0, 0, 0], radius: 1, embedding: b64(unit([1, 0, 0])), views: [] },
        { id: 1, level: 2, center: [1, 1, 1], radius: 1, embedding: b64(unit([1, 0.15, 0])), views: [] },
        { id: 2, level: 2, center: [2, 2, 2], radius: 1, embedding: b64(unit([0, 1, 0])), views: [] },
      ],
    };
    return [buildIndex(f), f.regions.map((r) => r.level)];
  };
  it("prefers the fine-level region when within fineDelta of the global best", () => {
    const [idx, lv] = file();
    const hit = search(new Float32Array([1, 0, 0]), idx, lv, P); // global best = region 0 (level 0); region 1 is close behind
    expect(hit.best?.index).toBe(1);
    expect(hit.confident).toBe(true);
  });
  it("falls back to the global best when the fine region is too far behind", () => {
    const [idx, lv] = file();
    const hit = search(new Float32Array([1, 0, 0]), idx, lv, { ...P, temperature: 20, fineDelta: 0 });
    expect(hit.best?.index).toBe(0);
  });
  it("reports no confident match below the threshold", () => {
    const [idx, lv] = file();
    expect(search(new Float32Array([0, 0, 1]), idx, lv, P).confident).toBe(false);
  });
});
