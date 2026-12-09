import Hero from "@/components/Hero";
import EvalTable from "@/components/EvalTable";
import { LogoMark } from "@/components/LogoMark";

const STEPS = [
  ["Capture", "51 ordinary photos of the scene. COLMAP recovers camera poses and a sparse point cloud; a Gaussian splat is trained on top (306,831 splats)."],
  ["Segment and embed", "The point cloud is clustered at three scales (bowl-sized to leaf-sized). For each cluster, the photos that see it are cropped and embedded with CLIP's image tower."],
  ["Encode your phrase", "CLIP's text tower runs in a Web Worker in your browser (quantized, cached after first load). No server, no API key."],
  ["Score and pin", "Each region is scored against your phrase with a LangSplat-style relevancy against canonical words. Best region gets the pin; low scores return no match."],
] as const;

export default function Page() {
  return (
    <main id="main">
      <Hero />
      <section id="how" className="mx-auto max-w-[var(--max)] px-[var(--margin)] py-[var(--space-section)]" aria-labelledby="how-h">
        <p className="t-meta tq-eyebrow text-accent">Pipeline</p>
        <h2 id="how-h" className="t-h2 mt-4">How it works</h2>
        <ol className="mt-12 grid gap-[var(--gap)] md:grid-cols-4">
          {STEPS.map(([t, d], i) => (
            <li key={t} className="border-t border-line pt-5">
              <span className="t-meta text-accent">0{i + 1}</span>
              <h3 className="t-h3 mt-4">{t}</h3>
              <p className="t-small mt-3 text-muted">{d}</p>
            </li>
          ))}
        </ol>
      </section>
      <section id="eval" className="mx-auto max-w-[var(--max)] px-[var(--margin)] pb-[var(--space-section)]" aria-labelledby="eval-h">
        <p className="t-meta tq-eyebrow text-accent">Honest numbers</p>
        <h2 id="eval-h" className="t-h2 mt-4">Evaluation</h2>
        <p className="t-lead mb-10 mt-5 max-w-[45em] text-muted">Queries are split into tune and held-out sets; the threshold was chosen on the tune set only. Negatives are things that are not in the scene.</p>
        <EvalTable />
      </section>
      <footer id="credits" className="border-t border-line px-[var(--margin)] py-16" aria-labelledby="cr-h">
        <div className="mx-auto max-w-[var(--max)]">
          <div className="flex items-center gap-3">
            <LogoMark className="h-8" />
            <h2 id="cr-h" className="t-h3">Tesseracq Labs</h2>
          </div>
          <p className="t-small mt-4 max-w-[45em] text-muted">
            Tesseracq3d Search is a Tesseracq Labs project. The scan (chili salmon bowl) is released under CC0. Built with three.js, Spark, GSAP and transformers.js; text model Xenova/clip-vit-base-patch16 (OpenAI CLIP). Relevancy follows LangSplat.
          </p>
          <p className="t-meta mt-6 flex flex-wrap gap-x-8 gap-y-2">
            <a className="text-accent underline-offset-4 hover:underline" href="https://tesseracqlabs.com">tesseracqlabs.com</a>
            <a className="text-accent underline-offset-4 hover:underline" href="#">Source on GitHub (link coming soon)</a>
          </p>
        </div>
      </footer>
    </main>
  );
}
