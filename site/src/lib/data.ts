import type { RegionsFile } from "./relevancy";
import { b64ToF32 } from "./relevancy";

/** Scene files are served immutable for a year (vercel.json), so a changed file needs a new version here. */
export const SCENE_V = "1";
export const sceneUrl = (path: string) => `/scene/${path}?v=${SCENE_V}`;

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url); // default cache: the files are immutable and the preload in layout.tsx is reused
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

/** Production reads /scene/regions.json only. The fixture is a dev fallback (never bundled in production builds). */
export async function loadRegions(): Promise<{ data: RegionsFile; fixture: boolean }> {
  try {
    return { data: await getJson<RegionsFile>(sceneUrl("regions.json")), fixture: false };
  } catch (e) {
    if (process.env.NODE_ENV !== "production") {
      const m = await import("../fixtures/regions.fixture.json");
      return { data: m.default as RegionsFile, fixture: true };
    }
    throw e;
  }
}

/** Text embeddings of the example chips, precomputed with the same model and dtype as the worker (scripts/make-presets.mjs). */
export async function loadPresets(): Promise<Map<string, Float32Array>> {
  const j = await getJson<{ presets: Record<string, string> }>(sceneUrl("presets.json"));
  return new Map(Object.entries(j.presets).map(([k, v]) => [k.toLowerCase(), b64ToF32(v)]));
}

export async function loadEval(): Promise<{ data: unknown; fixture: boolean } | null> {
  try {
    return { data: await getJson<unknown>(sceneUrl("eval-results.json")), fixture: false };
  } catch {
    if (process.env.NODE_ENV !== "production") {
      const m = await import("../fixtures/eval-results.fixture.json");
      return { data: m.default, fixture: true };
    }
    return null;
  }
}
