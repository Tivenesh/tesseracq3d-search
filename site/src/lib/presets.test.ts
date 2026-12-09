import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import chips from "./chips.json";
import { b64ToF32, buildIndex, search, type RegionsFile } from "./relevancy";

const presets = JSON.parse(readFileSync("public/scene/presets.json", "utf8")) as { model: string; dtype: string; dim: number; presets: Record<string, string> };
const regions = JSON.parse(readFileSync("public/scene/regions.json", "utf8")) as RegionsFile;

describe("precomputed chip embeddings", () => {
  it("has every chip, in the model and dtype the worker uses", () => {
    expect(presets.model).toBe(regions.model);
    expect(presets.dtype).toBe("fp16");
    expect(Object.keys(presets.presets).sort()).toEqual([...chips].sort());
  });
  it("are 512-d unit vectors", () => {
    for (const v of Object.values(presets.presets)) {
      const f = b64ToF32(v);
      expect(f.length).toBe(presets.dim);
      expect(Math.hypot(...f)).toBeCloseTo(1, 4);
    }
  });
  it("land green leaf and crab stick on different confident regions, keyboard on none", () => {
    const idx = buildIndex(regions);
    const levels = regions.regions.map((r) => r.level);
    const run = (q: string) => search(b64ToF32(presets.presets[q]), idx, levels, regions);
    const leaf = run("green leaf"), crab = run("crab stick"), kb = run("keyboard");
    expect(leaf.confident && crab.confident).toBe(true);
    expect(leaf.best!.index).not.toBe(crab.best!.index);
    expect(kb.confident).toBe(false);
  });
});
