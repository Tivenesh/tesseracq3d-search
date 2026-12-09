"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import type { Viewer } from "@/lib/viewer";
import { TextEncoder, type EncoderState } from "@/lib/encoder";
import { loadPresets, loadRegions, sceneUrl } from "@/lib/data";
import { report, whenDoorOpen } from "@/lib/load-progress";
import { buildIndex, search, type Index, type RegionsFile } from "@/lib/relevancy";
import chips from "@/lib/chips.json";
import Header from "./Header";

type Result =
  | { kind: "match"; query: string; regionIdx: number; rel: number; ms: number; instant: boolean }
  | { kind: "none"; query: string; rel: number; ms: number; instant: boolean }
  | { kind: "error"; query: string; message: string };

const mb = (n: number) => (n / 1048576).toFixed(0);

export default function Hero() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pinRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const viewerRef = useRef<Viewer | null>(null);
  const encRef = useRef<TextEncoder | null>(null);
  const presetsRef = useRef<Map<string, Float32Array> | null>(null);
  const seq = useRef(0);
  const [splat, setSplat] = useState<{ state: "loading" | "ready" | "error"; frac: number }>({ state: "loading", frac: 0 });
  const [enc, setEnc] = useState<EncoderState>({ status: "idle", loaded: 0, total: 0 });
  const [regions, setRegions] = useState<{ file: RegionsFile; index: Index; levels: number[]; fixture: boolean } | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [hasText, setHasText] = useState(false);
  const [coarse, setCoarse] = useState(false);
  const [interactive, setInteractive] = useState(true);

  // Viewer (three + Spark are imported dynamically so the first paint is not blocked on them).
  useEffect(() => {
    let dead = false;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ctx = gsap.context(() => {
      if (!reduced) {
        // Starts hidden under the preloader and plays when its door opens (same tween as before).
        const tl = gsap.from("[data-reveal]", { y: 28, opacity: 0, duration: 1.1, ease: "power3.out", stagger: 0.09, delay: 0.15, paused: true });
        void whenDoorOpen().then(() => tl.play());
      }
    }, rootRef);
    (async () => {
      try {
        const { Viewer } = await import("@/lib/viewer");
        if (dead || !canvasRef.current) return;
        const v = new Viewer({
          canvas: canvasRef.current,
          splatUrl: sceneUrl("chili-salmon-bowl.spz"),
          pinEl: pinRef.current,
          reducedMotion: reduced,
          onProgress: (f) => {
            report("splat", f * 0.92); // the last 8% is decode and upload
            setSplat({ state: "loading", frac: f });
          },
        });
        viewerRef.current = v;
        setCoarse(!v.interactive);
        setInteractive(v.interactive);
        await v.ready;
        if (dead) return;
        report("splat");
        setSplat({ state: "ready", frac: 1 });
        (window as unknown as { __t3d?: object }).__t3d = { viewer: v };
        await whenDoorOpen(); // the camera intro plays once the preloader has left
        if (!dead) v.intro();
      } catch (e) {
        console.warn("splat viewer failed", e);
        report("splat");
        if (!dead) setSplat({ state: "error", frac: 0 });
      }
    })();
    return () => {
      dead = true;
      ctx.revert();
      viewerRef.current?.dispose();
      viewerRef.current = null;
    };
  }, []);

  useEffect(() => {
    loadRegions()
      .then(({ data, fixture }) => {
        setRegions({ file: data, index: buildIndex(data), levels: data.regions.map((r) => r.level), fixture });
        report("regions");
      })
      .catch((e) => {
        report("regions");
        setDataError(String(e));
      });
    loadPresets().then((m) => (presetsRef.current = m)).catch(() => undefined); // chips then fall back to the model
    encRef.current = new TextEncoder(setEnc);
    (window as unknown as { __t3dEncode?: (t: string) => Promise<{ embedding: Float32Array }> }).__t3dEncode = (t) => encRef.current!.encode(t); // test hook for the parity check
    return () => encRef.current?.dispose();
  }, []);

  // The 127 MB text model loads only when the visitor focuses or types in the box. Chips never need it.
  const warm = useCallback(() => encRef.current?.load(), []);

  const run = useCallback(
    async (raw: string) => {
      const q = raw.trim();
      if (!q || !regions || !encRef.current) return;
      const mine = ++seq.current;
      setBusy(true);
      try {
        const t0 = performance.now();
        const preset = presetsRef.current?.get(q.toLowerCase());
        const embedding = preset ?? (await encRef.current.encode(q)).embedding;
        if (mine !== seq.current) return; // a newer search started while the model was loading
        const r = search(embedding, regions.index, regions.levels, regions.file);
        const ms = performance.now() - t0;
        if (r.best && r.confident) {
          setResult({ kind: "match", query: q, regionIdx: r.best.index, rel: r.best.rel, ms, instant: !!preset });
          const reg = regions.file.regions[r.best.index];
          viewerRef.current?.showPin(reg.center, reg.radius);
        } else {
          setResult({ kind: "none", query: q, rel: r.best?.rel ?? 0, ms, instant: !!preset });
          viewerRef.current?.hidePin();
        }
      } catch (e) {
        if (mine === seq.current) setResult({ kind: "error", query: q, message: String(e) });
      } finally {
        if (mine === seq.current) setBusy(false);
      }
    },
    [regions],
  );

  const matched = result?.kind === "match" && regions ? regions.file.regions[result.regionIdx] : null;
  const progressPct = enc.total ? Math.round((enc.loaded / enc.total) * 100) : 0;
  const status = useMemo(() => {
    if (dataError) return "Scene data failed to load.";
    if (enc.status === "error") return "Text model failed to load. Check your connection and reload.";
    if (enc.status === "loading") return `Loading text model (${mb(enc.loaded)} / ${mb(enc.total || 0)} MB, ${progressPct}%). Cached after the first visit.`;
    if (enc.status === "idle") return "Example chips search instantly. Typing your own phrase loads the text model once.";
    return "Text model ready. Search runs entirely in your browser.";
  }, [enc, dataError, progressPct]);

  return (
    <section ref={rootRef} className="relative isolate h-[100svh] min-h-[680px] w-full overflow-hidden" aria-label="Interactive 3D scene search">
      <div className="absolute inset-0">
        <canvas ref={canvasRef} className="block h-full w-full" role="img" aria-label="3D Gaussian splat scan of a bowl of salmon and crab stick on a wooden table. Drag to orbit, hold Ctrl and scroll to zoom." />
        <div ref={pinRef} className="pointer-events-none absolute left-0 top-0 opacity-0" aria-hidden="true">
          <div className="-translate-x-1/2 -translate-y-[calc(100%+14px)] whitespace-nowrap">
            <span className="tq-tag" data-tone="ink" data-testid="pin-label">{result?.kind === "match" ? result.query : ""}</span>
          </div>
        </div>
      </div>
      <div className="hero-scrim pointer-events-none absolute inset-0" />

      <Header />

      <div className="absolute inset-x-0 bottom-0 z-10 grid items-end gap-6 px-[var(--margin)] pb-8 lg:grid-cols-[minmax(0,640px)_minmax(0,1fr)] lg:pb-12">
        <div className="pointer-events-auto">
          <p data-reveal className={`t-meta tq-eyebrow mb-3 text-accent ${result ? "max-lg:hidden" : ""}`}>Tesseracq3d Search / open-vocabulary search in a live 3D scan</p>
          <h1 data-reveal className={`t-hero ${result ? "max-lg:hidden" : ""}`}>
            <span className="block">Type a phrase.</span>
            <span className="block">A <span className="tq-hl">pin</span> lands on it.</span>
          </h1>
          <form
            data-reveal
            role="search"
            className="mt-6 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void run(inputRef.current?.value ?? "");
            }}
          >
            <label htmlFor="q" className="sr-only">Search the scene</label>
            {/* Uncontrolled on purpose: React never re-writes the value, so text typed while the model loads cannot be lost. */}
            <input
              ref={inputRef}
              id="q"
              name="q"
              autoComplete="off"
              spellCheck={false}
              onFocus={warm}
              onInput={(e) => {
                warm();
                setHasText(e.currentTarget.value.trim().length > 0);
              }}
              placeholder="crab stick, green leaf, keyboard..."
              className="min-w-0 flex-1 border border-line bg-surface/90 px-4 py-3 text-base text-ink placeholder:text-meta focus:border-accent"
            />
            <button type="submit" disabled={!regions || busy || !hasText} className="tq-btn" data-variant="primary">
              <span className="tq-btn__shape" aria-hidden="true"><span className="tq-btn__slab" /></span>
              <span>{busy ? "..." : "Find"}</span>
            </button>
          </form>
          <ul data-reveal className="mt-3 flex flex-wrap gap-x-1 gap-y-1" aria-label="Example searches">
            {chips.map((c) => (
              <li key={c}>
                <button
                  type="button"
                  disabled={!regions}
                  onClick={() => {
                    if (inputRef.current) inputRef.current.value = c;
                    setHasText(true);
                    void run(c);
                  }}
                  className="tq-chip t-meta"
                >
                  {c}
                </button>
              </li>
            ))}
          </ul>
          <div data-reveal className="mt-3 min-h-[3.4em]" role="status" aria-live="polite">
            <p className="font-mono text-[11px] tracking-wide text-meta" data-testid="status">{status}</p>
            {enc.status === "loading" && (
              <div className="mt-2 h-[3px] w-full max-w-sm overflow-hidden bg-line" aria-hidden="true">
                <div className="h-full origin-left bg-accent" style={{ transform: `scaleX(${progressPct / 100})`, transition: "transform 0.3s var(--tq-ease-out)" }} />
              </div>
            )}
            {splat.state === "loading" && <p className="mt-1 font-mono text-[11px] text-meta">Loading scan {Math.round(splat.frac * 100)}%</p>}
            {splat.state === "error" && <p className="mt-1 font-mono text-[11px] text-[var(--c-danger)]">Could not start WebGL2 here. The search still works, but the 3D view is unavailable.</p>}
            {regions?.fixture && <p className="mt-1 font-mono text-[11px] text-[var(--c-danger)]">DEV: using fixture regions</p>}
          </div>
        </div>

        <aside className="pointer-events-auto lg:w-[min(420px,100%)] lg:justify-self-end" aria-live="polite" data-testid="result" data-state={result?.kind ?? "idle"}>
          {result?.kind === "match" && matched && (
            <div className="border border-line bg-ground/85 p-4">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="t-h3">&ldquo;{result.query}&rdquo;</h2>
                <span className="t-meta text-accent" data-testid="ms">{result.ms.toFixed(0)} ms{result.instant ? " instant" : ""}</span>
              </div>
              <p className="t-meta mt-1 text-meta">
                region {matched.id} / level {matched.level} / relevancy {result.rel.toFixed(3)}
              </p>
              <ul className="mt-3 grid grid-cols-2 gap-2">
                {matched.views.slice(0, 2).map((v) => (
                  <li key={v.image}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={sceneUrl(v.image)} alt={`Source photo ${v.viewId} supporting the match for ${result.query}`} width={256} height={192} loading="lazy" decoding="async" className="aspect-[4/3] w-full object-cover max-lg:aspect-[2/1]" />
                    <p className="t-meta mt-1 text-[10px] text-meta">photo {v.viewId}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result?.kind === "none" && (
            <div className="border border-line bg-ground/85 p-4">
              <h2 className="t-h3">No confident match</h2>
              <p className="t-small mt-2 text-muted">&ldquo;{result.query}&rdquo; is probably not in this scene. Best relevancy {result.rel.toFixed(3)} was under the evaluated threshold.</p>
              <p className="t-meta mt-1 text-meta">{result.ms.toFixed(0)} ms</p>
            </div>
          )}
          {result?.kind === "error" && (
            <div className="border border-[var(--c-danger)]/50 bg-ground/85 p-4 text-sm">Search failed: {result.message}</div>
          )}
        </aside>
      </div>

      {coarse && (
        <button
          type="button"
          onClick={() => {
            const next = !interactive;
            viewerRef.current?.setInteractive(next);
            setInteractive(next);
          }}
          className="tq-btn absolute right-[var(--margin)] top-[4.25rem] z-20"
          data-variant="outline"
          data-size="sm"
          data-testid="touch-toggle"
          aria-pressed={interactive}
        >
          <span className="tq-btn__shape" aria-hidden="true"><span className="tq-btn__slab" /></span>
          <span>{interactive ? "Done rotating" : "Tap to rotate"}</span>
        </button>
      )}
    </section>
  );
}
