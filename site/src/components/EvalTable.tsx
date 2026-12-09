"use client";
import { useEffect, useState } from "react";
import { loadEval } from "@/lib/data";

type Q = { query: string; set?: string; kind?: string; expected?: string; rel?: number; pass?: boolean; how_labelled?: string };
type Ev = { threshold?: number; summary?: Record<string, string | number>; queries?: Q[] };

const SHOW = ["held_out_positives_pass", "held_out_negatives_rejected", "all_positives_pass", "all_negatives_rejected", "text_embed_plus_score_ms_per_query"];

export default function EvalTable() {
  const [ev, setEv] = useState<Ev | null | undefined>(undefined);
  useEffect(() => {
    loadEval().then((r) => setEv(r ? (r.data as Ev) : null));
  }, []);
  if (ev === undefined) return <p className="t-meta text-meta">Loading results...</p>;
  if (!ev || !ev.queries?.length) return <p className="t-meta text-meta">Evaluation results are not published yet.</p>;
  return (
    <div>
      {ev.summary && (
        <dl className="mb-8 grid grid-cols-2 gap-[var(--gap)] md:grid-cols-4">
          {Object.entries(ev.summary).filter(([k]) => SHOW.includes(k)).map(([k, v]) => (
            <div key={k} className="border-t border-line pt-4">
              <dt className="t-meta text-[10px] text-meta">{k.replace(/_/g, " ")}</dt>
              <dd className="t-h3 mt-2">{String(v)}</dd>
            </div>
          ))}
          {ev.threshold !== undefined && (
            <div className="border-t border-line pt-4">
              <dt className="t-meta text-[10px] text-meta">threshold</dt>
              <dd className="t-h3 mt-2">{ev.threshold}</dd>
            </div>
          )}
        </dl>
      )}
      <div className="overflow-x-auto border border-line">
        <table className="w-full min-w-[640px] border-collapse text-left text-sm">
          <caption className="sr-only">Query evaluation: positives should land on the right region, negatives should be rejected</caption>
          <thead className="t-meta bg-surface text-[10px] text-meta">
            <tr>
              {["Query", "Set", "Kind", "Expected", "Relevancy", "Result"].map((h) => (
                <th key={h} scope="col" className="px-4 py-3 font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ev.queries.map((q) => (
              <tr key={q.query} className="border-t border-line">
                <th scope="row" className="px-4 py-2.5 font-medium">{q.query}</th>
                <td className="px-4 py-2.5 text-muted">{q.set ?? ""}</td>
                <td className="px-4 py-2.5 text-muted">{q.kind ?? ""}</td>
                <td className="px-4 py-2.5 text-muted" title={q.how_labelled}>{q.expected ?? ""}</td>
                <td className="px-4 py-2.5 font-mono text-muted">{q.rel?.toFixed(3) ?? ""}</td>
                <td className={`px-4 py-2.5 font-mono text-xs uppercase ${q.pass ? "text-accent" : "text-[var(--c-danger)]"}`}>{q.pass ? "pass" : "miss"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
