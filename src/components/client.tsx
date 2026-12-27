"use client";
import { useActionState, useCallback, useEffect, useState, useTransition, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Result } from "@/lib/actions";
import type { ShareKind } from "@/lib/share";
import { share } from "@/lib/actions";

export function Pwa() {
  useEffect(() => { if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") navigator.serviceWorker.register("/sw.js").catch(() => {}); }, []);
  return null;
}
/** Keeps an open screen in step with other devices: on return to the tab, and every 30 s on list screens.
 *  A refresh re-reads the records but leaves anything being typed alone. */
export function LiveRefresh() {
  const router = useRouter(), path = usePathname();
  useEffect(() => {
    const live = ["/", "/lab", "/invoices", "/inventory", "/messages"].includes(path);
    const seen = () => { if (document.visibilityState === "visible") router.refresh(); };
    const t = live ? setInterval(seen, 30000) : undefined;
    document.addEventListener("visibilitychange", seen);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", seen); };
  }, [path, router]);
  return null;
}
export function Note({ r }: { r?: Result }) {
  if (!r?.error && !r?.ok) return null;
  return <p role={r.error ? "alert" : "status"} className={`rounded-lg border px-3 py-2 text-sm ${r.error ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}>{r.error ?? r.ok}</p>;
}

/** A form bound to a server action, with pending state and an inline result message. */
export function ActionForm({ action, children, submit, className = "grid gap-3", then, tone = "btn-main", reset }: { action: (p: Result, f: FormData) => Promise<Result>; children: ReactNode; submit: string; className?: string; then?: string; tone?: string; reset?: boolean }) {
  const router = useRouter();
  const [key, setKey] = useState(0);
  const [r, act, busy] = useActionState(async (p: Result, f: FormData) => {
    const res = await action(p, f);
    if (res.ok && then) router.push(then.replace(":id", res.id ?? ""));
    if (res.ok && reset) setKey((k) => k + 1);
    return res;
  }, {});
  // onSubmit rather than action= so React does not clear what was typed when the server refuses it
  const [, start] = useTransition();
  return <form key={key} className={className} onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); start(() => act(f)); }}>
    {children}<div className="col-span-full grid gap-3"><Note r={r} /><div><button className={`btn ${tone}`} disabled={busy}>{busy ? "Saving…" : submit}</button></div></div>
  </form>;
}

export function ActButton({ run, children, className = "btn", confirm }: { run: () => Promise<Result>; children: ReactNode; className?: string; confirm?: string }) {
  const [busy, start] = useTransition(), [r, set] = useState<Result>({});
  return <span className="inline-grid gap-2"><button type="button" className={className} disabled={busy} onClick={() => { if (!confirm || window.confirm(confirm)) start(async () => set(await run())); }}>{busy ? "Working…" : children}</button>{r.error && <Note r={r} />}</span>;
}

export function ShareButton({ kind, id, api }: { kind: ShareKind; id: string; api: boolean }) {
  const [busy, start] = useTransition(), [r, set] = useState<Result>({});
  const label = { invoice: "bill", payment: "payment confirmation", report: "report", due: "reminder", refill: "reminder" }[kind];
  const send = (channel: "manual" | "api") => {
    // open the tab during the tap, otherwise phones block it as a pop-up
    const w = channel === "manual" ? window.open("", "_blank") : null;
    start(async () => { const x = await share(kind, id, channel); set(x); if (w) { if (x.url) w.location.href = x.url; else w.close(); } });
  };
  return <div className="grid gap-2"><div className="flex flex-wrap gap-2">
    {api && <button className="btn btn-go" disabled={busy} onClick={() => send("api")}>Send {label} on WhatsApp</button>}
    <button className={`btn ${api ? "" : "btn-go"}`} disabled={busy} onClick={() => send("manual")}>{busy ? "Preparing…" : api ? "Share manually" : `WhatsApp ${label}`}</button></div>
    <Note r={r} />{r.url && <a className="link text-sm" href={r.url} target="_blank" rel="noreferrer">Open WhatsApp again</a>}</div>;
}

/** Debounced search over /api/search. Results are only ever shown for the exact text now in the box,
 *  so a fast click or barcode scan cannot pick a row left over from the previous search. */
export function useSearch<T>(type: string) {
  const [q, setQ] = useState(""), [got, setGot] = useState<{ q: string; rows: T[]; bad?: boolean } | null>(null);
  const find = useCallback(async (text: string): Promise<T[]> => {
    const r = await fetch(`/api/search?t=${type}&q=${encodeURIComponent(text)}`);
    if (!r.ok) throw new Error("search failed");
    return r.json();
  }, [type]);
  useEffect(() => {
    if (q.trim().length < 2) return;
    let live = true;
    const t = setTimeout(() => find(q).then((rows) => live && setGot({ q, rows }), () => live && setGot({ q, rows: [], bad: true })), 200);
    return () => { live = false; clearTimeout(t); };
  }, [q, find]);
  const hit = got?.q === q ? got : null;
  const state: "idle" | "busy" | "done" | "error" = q.trim().length < 2 ? "idle" : !hit ? "busy" : hit.bad ? "error" : "done";
  return { q, setQ, rows: hit?.rows ?? [], state, find };
}

export type Cust = { id: string; code: string; name: string; phone: string | null; age: number | null; gender: string | null };
export function CustomerPicker({ value, onPick, label = "Customer" }: { value: Cust | null; onPick: (c: Cust | null) => void; label?: string }) {
  const s = useSearch<Cust>("customers");
  if (value) return <div><span className="label">{label}</span><div className="flex min-h-10 items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm"><span><b>{value.name}</b> {[value.phone, value.age != null && `${value.age} yrs`, value.gender].filter(Boolean).join(", ")}</span><button type="button" className="link" onClick={() => onPick(null)}>Change</button></div></div>;
  return <div className="relative"><label className="label" htmlFor="cust">{label}</label>
    <input id="cust" className="input" placeholder="Search by phone, name or ID" autoComplete="off" value={s.q} onChange={(e) => s.setQ(e.target.value)} />
    {s.state !== "idle" && <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-line bg-white shadow-lg">
      {s.rows.map((c) => <li key={c.id}><button type="button" className="w-full px-3 py-2.5 text-left text-sm hover:bg-wash" onClick={() => { onPick(c); s.setQ(""); }}><b>{c.name}</b> <span className="text-mute">{[c.phone, c.age != null && `${c.age} yrs`, c.code].filter(Boolean).join(", ")}</span></button></li>)}
      {s.state === "done" && !s.rows.length && <li className="px-3 py-2.5 text-sm text-mute">No match. <a className="link" href={`/customers/new?q=${encodeURIComponent(s.q)}`}>Add a new customer</a></li>}
      {s.state === "error" && <li className="px-3 py-2.5 text-sm text-red-700">Search failed. Check your internet.</li>}
      {s.state === "busy" && !s.rows.length && <li className="px-3 py-2.5 text-sm text-mute">Searching…</li>}
    </ul>}</div>;
}
export function PayRows({ pays, set, total }: { pays: { mode: string; amount: string; reference: string }[]; set: (p: { mode: string; amount: string; reference: string }[]) => void; total: number }) {
  const upd = (i: number, k: string, v: string) => set(pays.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  const paid = pays.reduce((a, p) => a + (Number(p.amount) || 0), 0), due = Math.round((total - paid) * 100) / 100;
  return <div className="grid gap-2">
    {pays.map((p, i) => <div key={i} className="grid grid-cols-[6rem_1fr_auto] gap-2">
      <select aria-label="Payment mode" className="input" value={p.mode} onChange={(e) => upd(i, "mode", e.target.value)}><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option></select>
      <input aria-label="Amount" className="input" type="number" inputMode="decimal" min="0" step="0.01" placeholder="Amount" value={p.amount} onChange={(e) => upd(i, "amount", e.target.value)} />
      <button type="button" className="btn btn-sm" aria-label="Remove payment" onClick={() => set(pays.filter((_, j) => j !== i))}>Remove</button>
      {p.mode !== "cash" && <input aria-label="Reference number" className="input col-span-3" placeholder="Reference no (optional). Never enter card numbers." maxLength={40} value={p.reference} onChange={(e) => upd(i, "reference", e.target.value)} />}
    </div>)}
    <div className="flex flex-wrap items-center gap-2">
      {(["cash", "upi", "card"] as const).map((m) => <button key={m} type="button" className="btn btn-sm" disabled={due <= 0} onClick={() => set([...pays, { mode: m, amount: String(due), reference: "" }])}>{m === "cash" ? "Cash" : m === "upi" ? "UPI" : "Card"} {due > 0 ? due.toFixed(0) : ""}</button>)}
      <span className={`ml-auto text-sm font-medium ${due < 0 ? "text-red-700" : due > 0 ? "text-amber-800" : "text-leaf"}`}>{due < 0 ? `₹${-due} too much` : due > 0 ? `₹${due} on credit` : "Fully paid"}</span></div>
  </div>;
}
