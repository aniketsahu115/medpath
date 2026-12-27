"use client";
import { useState } from "react";
import { inr } from "@/lib/format";
export type DayRow = { d: string; store: number; lab: number };
const short = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const compact = (n: number) => "₹" + new Intl.NumberFormat("en-IN", { notation: "compact" }).format(n);

/** Grouped daily bars: one axis, fixed colour per unit, tooltip on hover or focus, and a table view. */
export function DayChart({ rows, store, lab }: { rows: DayRow[]; store: boolean; lab: boolean }) {
  const [on, set] = useState<number | null>(null);
  const series = [store && ["store", "Medical store", "bg-series-store"], lab && ["lab", "Pathology", "bg-series-lab"]].filter(Boolean) as ["store" | "lab", string, string][];
  const peak = Math.max(1, ...rows.flatMap((r) => series.map(([k]) => r[k]))), mag = 10 ** Math.floor(Math.log10(peak)), top = [1, 2, 4, 5, 10].map((x) => x * mag).find((x) => x >= peak)!;
  const r = on == null ? null : rows[on];
  return <div>
    {series.length > 1 && <ul className="mb-3 flex gap-4 text-sm">{series.map(([k, l, c]) => <li key={k} className="flex items-center gap-2"><span className={`size-3 rounded-sm ${c}`} />{l}</li>)}</ul>}
    <div className="grid grid-cols-[3rem_1fr] gap-2">
      <div className="flex h-48 flex-col justify-between text-right text-xs text-mute">{[top, top / 2, 0].map((t) => <span key={t} className="-my-2">{compact(t)}</span>)}</div>
      <div className="relative h-48 border-b border-slate-400" onMouseLeave={() => set(null)}>
        <div className="absolute inset-x-0 top-0 border-t border-line" /><div className="absolute inset-x-0 top-1/2 border-t border-line" />
        <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${rows.length}, 1fr)` }}>
          {rows.map((x, i) => <button type="button" key={x.d} aria-label={`${short(x.d)}: ${series.map(([k, l]) => `${l} ${inr(x[k])}`).join(", ")}`} onMouseEnter={() => set(i)} onFocus={() => set(i)} onBlur={() => set(null)} onClick={() => set(i)}
            className={`flex h-full items-end justify-center gap-0.5 px-0.5 ${on === i ? "bg-slate-500/10" : ""}`}>{series.map(([k, , c]) => <span key={k} className={`w-full max-w-4 rounded-t ${c}`} style={{ height: `${Math.max(0, x[k]) / top * 100}%` }} />)}</button>)}
        </div>
        {r && <div role="status" className="pointer-events-none absolute top-0 z-10 rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-lg" style={on! < rows.length / 2 ? { left: `${(on! + 1.2) / rows.length * 100}%` } : { right: `${(rows.length - on! + 0.2) / rows.length * 100}%` }}><p className="mb-1 font-semibold">{short(r.d)}</p>{series.map(([k, l, c]) => <p key={k} className="flex items-center gap-2 whitespace-nowrap"><span className={`size-2 rounded-sm ${c}`} />{l}: <b>{inr(r[k])}</b></p>)}</div>}
      </div>
      <span /><div className="flex justify-between text-xs text-mute">{[0, Math.floor(rows.length / 2), rows.length - 1].map((i) => <span key={i}>{short(rows[i].d)}</span>)}</div>
    </div>
    <details className="mt-3 text-sm"><summary className="link">Show as table</summary><table className="table mt-2"><thead><tr><th>Date</th>{series.map(([k, l]) => <th key={k} className="n">{l}</th>)}</tr></thead><tbody>{rows.map((x) => <tr key={x.d}><td>{short(x.d)}</td>{series.map(([k]) => <td key={k} className="n">{inr(x[k])}</td>)}</tr>)}</tbody></table></details>
  </div>;
}
