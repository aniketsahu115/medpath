"use client";
import { useState, useTransition } from "react";
import { returnSale, saveResults, type Result } from "@/lib/actions";
import { Note } from "./client";

export function ReturnForm({ id, items }: { id: string; items: { id: string; description: string; qty: number; returned_qty: number }[] }) {
  const [q, setQ] = useState<Record<string, string>>({}), [mode, setMode] = useState("cash"), [stock, setStock] = useState(true), [why, setWhy] = useState(""), [r, setR] = useState<Result>({}), [busy, start] = useTransition();
  return <div className="grid gap-3"><ul className="grid gap-2">{items.map((x) => <li key={x.id} className="flex items-center justify-between gap-3 text-sm"><span>{x.description}<span className="block text-xs text-mute">{x.qty - x.returned_qty} of {x.qty} can be returned</span></span><input aria-label={`Return quantity for ${x.description}`} className="input max-w-24" type="number" min="0" max={x.qty - x.returned_qty} disabled={x.qty === x.returned_qty} value={q[x.id] ?? ""} onChange={(e) => setQ({ ...q, [x.id]: e.target.value })} /></li>)}</ul>
    <label><span className="label">Reason</span><input className="input" value={why} onChange={(e) => setWhy(e.target.value)} /></label><label><span className="label">Refund by</span><select className="input" value={mode} onChange={(e) => setMode(e.target.value)}><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option></select></label>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={stock} onChange={(e) => setStock(e.target.checked)} />Put back into stock (untick if damaged)</label><Note r={r} />
    <div><button className="btn" disabled={busy} onClick={() => start(async () => { const x = await returnSale(id, items.map((i) => ({ item_id: i.id, qty: Number(q[i.id]) || 0 })), mode, stock, why); setR(x); if (x.ok) setQ({}); })}>{busy ? "Saving…" : "Save return"}</button></div></div>;
}

type Res = { id: string; tseq: number; test_name: string; name: string; uom: string; lo: number | null; hi: number | null; ref_text: string; value: string; calc: { auto?: boolean } | null; prev?: string };
const auto = (x: Res) => !!x.calc && x.calc.auto !== false;
export function ResultsForm({ id, rows, locked }: { id: string; rows: Res[]; locked: boolean }) {
  const [v, setV] = useState(() => Object.fromEntries(rows.map((x) => [x.id, auto(x) ? "" : x.value]))), [r, setR] = useState<Result>({}), [busy, start] = useTransition();
  const flag = (x: Res) => { const s = (auto(x) ? x.value : v[x.id] ?? "").trim(); if (!/^-?\d+(\.\d+)?$/.test(s)) return ""; const n = Number(s); return x.lo != null && n < x.lo ? "Low" : x.hi != null && n > x.hi ? "High" : ""; };
  return <form onSubmit={(e) => { e.preventDefault(); start(async () => setR(await saveResults(id, rows.filter((x) => !auto(x)).map((x) => ({ id: x.id, value: v[x.id] }))))); }}>
    {rows.map((x, i) => <div key={x.id}>{x.tseq !== rows[i - 1]?.tseq && <h3 className="mt-4 mb-1 font-semibold text-brand first:mt-0">{x.test_name}</h3>}
      <div className="grid grid-cols-[1fr_8rem] items-center gap-x-3 gap-y-1 border-b border-line/70 py-2 text-sm sm:grid-cols-[1fr_10rem_4rem_12rem]"><label htmlFor={x.id}>{x.name}</label>{locked ? <b>{x.value}</b> : auto(x) ? <output id={x.id} className="text-mute">{x.value ? <b className="text-ink">{x.value}</b> : "Calculated on save"}</output> : <input id={x.id} className="input" value={v[x.id]} onChange={(e) => setV({ ...v, [x.id]: e.target.value })} />}<b className="text-red-700">{flag(x)}</b><span className="text-mute">{x.ref_text || (x.lo != null || x.hi != null ? `${x.lo ?? ""} to ${x.hi ?? ""}` : "")} {x.uom}{x.prev && <span className="block text-xs">Last time: {x.prev}</span>}</span></div></div>)}
    {!locked && <div className="mt-4 grid gap-3"><Note r={r} /><div><button className="btn btn-main" disabled={busy}>{busy ? "Saving…" : "Save results"}</button></div></div>}</form>;
}
