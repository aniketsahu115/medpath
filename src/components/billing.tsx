"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createBooking, createPurchase, createSale, fixPurchase, readBill, saveTest, type Result } from "@/lib/actions";
import { expiry, inr, packs } from "@/lib/format";
import { ScanButton } from "./scan";
import { CustomerPicker, Note, PayRows, useSearch, type Cust } from "./client";

type Batch = { id: string; batch_no: string; expiry: string; mrp: number; qty: number };
type Med = { id: string; name: string; generic: string; manufacturer: string; pack_label: string; pack_size: number; gst_rate: number; schedule: string; rack: string; batches: Batch[] };
type Pay = { mode: string; amount: string; reference: string };
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const pays = (p: Pay[]) => p.filter((x) => Number(x.amount) > 0).map((x) => ({ ...x, amount: Number(x.amount) }));

export function SaleForm({ unitId, gst, doctors }: { unitId: string; gst: boolean; doctors: { name: string; address: string }[] }) {
  const router = useRouter(), s = useSearch<Med>("medicines");
  const [ref] = useState(() => crypto.randomUUID()); // same reference on retry, so a bill is never saved twice
  const [lines, setLines] = useState<{ med: Med; batch: Batch; qty: string; disc: string }[]>([]);
  const [cust, setCust] = useState<Cust | null>(null), [name, setName] = useState(""), [doc, setDoc] = useState(""), [addr, setAddr] = useState("");
  const [pay, setPay] = useState<Pay[]>([]), [r, setR] = useState<Result>({}), [busy, start] = useTransition();
  const calc = lines.map((l) => { const gross = r2(l.batch.mrp * (Number(l.qty) || 0) / l.med.pack_size), amt = r2(gross * (100 - (Number(l.disc) || 0)) / 100); return { gross, amt, tax: gst ? r2(amt - r2(amt * 100 / (100 + l.med.gst_rate))) : 0 }; });
  const sum = (k: "gross" | "amt" | "tax") => r2(calc.reduce((a, c) => a + c[k], 0)), total = Math.round(sum("amt"));
  const rx = lines.some((l) => l.med.schedule !== "OTC"), h1 = lines.some((l) => ["H1", "X"].includes(l.med.schedule));
  const upd = (i: number, p: Partial<(typeof lines)[number]>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const add = (med: Med) => {
    const free = med.batches.find((b) => !lines.some((l) => l.batch.id === b.id));
    if (!free) return setR({ error: med.batches.length ? "Every batch of this medicine is already on the bill." : `${med.name} is out of stock.` });
    setR({}); setLines([...lines, { med, batch: free, qty: String(Math.min(med.pack_size, free.qty)), disc: "" }]); s.setQ("");
  };
  // Enter, or a barcode scanner: look up exactly this text, and add it only when the match is certain
  const scan = async (text: string) => {
    if (text.trim().length < 2) return;
    try {
      const found = await s.find(text);
      if (found.length === 1) add(found[0]); else setR({ error: found.length ? "More than one medicine matches. Choose one from the list." : `No medicine found for "${text}".` });
    } catch { setR({ error: "Search failed. Check your internet." }); }
  };
  const submit = () => start(async () => {
    const x = await createSale({ unit_id: unitId, client_ref: ref, customer_id: cust?.id ?? "", customer_name: name, doctor_name: doc, doctor_address: addr, items: lines.map((l) => ({ batch_id: l.batch.id, qty: Number(l.qty), discount_pct: Number(l.disc) || 0 })), payments: pays(pay) });
    setR(x); if (x.id) router.push(`/invoices/${x.id}?new=1`);
  });
  return <div className="grid items-start gap-4 lg:grid-cols-[1fr_22rem]">
    <section className="card grid min-w-0 gap-4">
      <div className="relative"><label className="label" htmlFor="med">Add medicine</label><div className="flex gap-2"><input id="med" autoFocus className="input" autoComplete="off" placeholder="Type a name or generic, or scan a barcode" value={s.q} onChange={(e) => s.setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); scan(e.currentTarget.value); } }} /><ScanButton onCode={scan} /></div>
        {s.state !== "idle" && <ul className="absolute z-20 mt-1 max-h-96 w-full overflow-auto rounded-lg border border-line bg-white shadow-lg">{s.rows.map((m) => { const q = m.batches.reduce((a, b) => a + b.qty, 0); return <li key={m.id}><button type="button" onClick={() => add(m)} className="flex w-full justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-wash"><span><b>{m.name}</b>{m.schedule !== "OTC" && ` (Sch ${m.schedule})`}<span className="block text-xs text-mute">{[m.generic, m.rack && `Rack ${m.rack}`].filter(Boolean).join(", ")}</span></span><span className={`text-right text-xs ${q ? "text-mute" : "font-medium text-red-700"}`}>{q ? <>{packs(q, m.pack_size, m.pack_label)}<br />MRP {inr(m.batches[0].mrp)}</> : <>Out of stock{m.generic && <><br />Search the generic for substitutes</>}</>}</span></button></li>; })}
          {s.state === "done" && !s.rows.length && <li className="px-3 py-2.5 text-sm text-mute">No medicine found.</li>}{s.state === "busy" && !s.rows.length && <li className="px-3 py-2.5 text-sm text-mute">Searching…</li>}{s.state === "error" && <li className="px-3 py-2.5 text-sm text-red-700">Search failed. Check your internet.</li>}</ul>}</div>
      {!lines.length && <p className="py-10 text-center text-sm text-mute">Search above to add the first medicine.</p>}
      <ul className="divide-y divide-line">{lines.map((l, i) => <li key={l.batch.id} className="grid grid-cols-6 gap-2 py-3 sm:grid-cols-[1fr_11rem_5rem_5rem_6rem]">
        <div className="col-span-4 sm:col-span-1"><p className="font-medium">{l.med.name} {l.med.schedule !== "OTC" && <span className="text-xs text-red-700">Sch {l.med.schedule}</span>}</p><p className="text-xs text-mute">MRP {inr(l.batch.mrp)} per {l.med.pack_label}{l.med.pack_size > 1 && ` of ${l.med.pack_size}`}</p><button type="button" className="text-xs font-medium text-red-700 hover:underline" onClick={() => setLines(lines.filter((_, j) => j !== i))}>Remove</button></div>
        <p className="col-span-2 text-right font-medium tabular-nums sm:order-last sm:col-span-1">{inr(calc[i].amt)}</p>
        <label className="col-span-3 sm:col-span-1"><span className="text-xs text-mute">Batch</span><select className="input" value={l.batch.id} onChange={(e) => upd(i, { batch: l.med.batches.find((b) => b.id === e.target.value)! })}>{l.med.batches.filter((b) => b.id === l.batch.id || !lines.some((x) => x.batch.id === b.id)).map((b) => <option key={b.id} value={b.id}>{b.batch_no}, {expiry(b.expiry)}, {b.qty} left</option>)}</select></label>
        <label className="col-span-2 sm:col-span-1"><span className="text-xs text-mute">Units</span><input className="input" type="number" inputMode="numeric" min="1" max={l.batch.qty} value={l.qty} onChange={(e) => upd(i, { qty: e.target.value })} aria-invalid={Number(l.qty) > l.batch.qty} /></label>
        <label><span className="text-xs text-mute">Disc %</span><input className="input px-2" type="number" inputMode="decimal" min="0" max="100" value={l.disc} onChange={(e) => upd(i, { disc: e.target.value })} /></label>
        {Number(l.qty) > l.batch.qty && <p className="col-span-full text-xs text-red-700">Only {l.batch.qty} left in this batch. Add the medicine again to use another batch.</p>}</li>)}</ul>
    </section>
    <section className="card grid gap-4 lg:sticky lg:top-5">
      <CustomerPicker value={cust} onPick={setCust} />
      {!cust && <label><span className="label">Or name only {rx ? "(needed for Schedule H)" : "(optional)"}</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Walk-in" /></label>}
      {(rx || doc) && <><label><span className="label">Doctor {rx && <span className="text-red-700">*</span>}</span><input className="input" list="docs" value={doc} onChange={(e) => { setDoc(e.target.value); const d = doctors.find((x) => x.name === e.target.value); if (d?.address) setAddr(d.address); }} /><datalist id="docs">{doctors.map((d) => <option key={d.name} value={d.name} />)}</datalist></label>
        <label><span className="label">Doctor&apos;s address {h1 && <span className="text-red-700">*</span>}</span><input className="input" value={addr} onChange={(e) => setAddr(e.target.value)} /></label></>}
      <dl className="grid grid-cols-2 gap-1 text-sm [&_dd]:text-right [&_dd]:tabular-nums"><dt className="text-mute">Gross</dt><dd>{inr(sum("gross"))}</dd><dt className="text-mute">Discount</dt><dd>{inr(sum("gross") - sum("amt"))}</dd>{gst && <><dt className="text-mute">GST included</dt><dd>{inr(sum("tax"))}</dd></>}<dt className="border-t border-line pt-2 text-base font-semibold">Total</dt><dd className="border-t border-line pt-2 text-xl font-semibold">{inr(total)}</dd></dl>
      <PayRows pays={pay} set={setPay} total={total} /><Note r={r} />
      <button className="btn btn-main min-h-12 text-base" disabled={busy || !lines.length} onClick={submit}>{busy ? "Saving…" : `Save bill ${lines.length ? inr(total) : ""}`}</button>
    </section></div>;
}

export function BookingForm({ unitId, tests, packages, doctors }: { unitId: string; packages: { id: string; name: string; price: number; test_ids: string[] }[]; tests: { id: string; code: string; name: string; category: string; price: number; sample_type: string }[]; doctors: { name: string }[] }) {
  const router = useRouter(), [ref] = useState(() => crypto.randomUUID());
  const [cust, setCust] = useState<Cust | null>(null), [doc, setDoc] = useState(""), [q, setQ] = useState(""), [sel, setSel] = useState<string[]>([]), [pk, setPk] = useState<string[]>([]), [disc, setDisc] = useState(""), [rem, setRem] = useState("");
  const [pay, setPay] = useState<Pay[]>([]), [r, setR] = useState<Result>({}), [busy, start] = useTransition();
  const packed = packages.filter((k) => pk.includes(k.id)), inside = packed.flatMap((k) => k.test_ids), chosen = [...packed, ...tests.filter((t) => sel.includes(t.id) && !inside.includes(t.id))], gross = chosen.reduce((a, t) => a + t.price, 0);
  const total = Math.round(r2(chosen.reduce((a, t) => a + r2(t.price * (100 - (Number(disc) || 0)) / 100), 0)));
  const shown = tests.filter((t) => `${t.name} ${t.code} ${t.category}`.toLowerCase().includes(q.toLowerCase()));
  const submit = () => start(async () => { const x = await createBooking({ unit_id: unitId, client_ref: ref, customer_id: cust?.id ?? null, doctor_name: doc, packages: pk, tests: sel.filter((t) => !inside.includes(t)), discount_pct: Number(disc) || 0, remarks: rem, payments: pays(pay) }); setR(x); if (x.id) router.push(`/lab/${x.id}`); });
  return <div className="grid items-start gap-4 lg:grid-cols-[1fr_22rem]">
    <section className="card grid gap-4"><CustomerPicker value={cust} onPick={setCust} label="Patient" />{cust && (cust.age == null || !cust.gender) && <Note r={{ error: "Add this patient's age and gender on their customer page first. Normal ranges depend on them." }} />}
      <label><span className="label">Referred by (optional)</span><input className="input" list="docs" value={doc} onChange={(e) => setDoc(e.target.value)} /><datalist id="docs">{doctors.map((d) => <option key={d.name} value={d.name} />)}</datalist></label>
      {packages.length > 0 && <fieldset><legend className="label">Packages</legend><ul className="grid gap-1 sm:grid-cols-2">{packages.map((k) => <li key={k.id}><label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line p-3 text-sm has-checked:border-leaf has-checked:bg-emerald-50"><input type="checkbox" className="mt-1 size-4 accent-leaf" checked={pk.includes(k.id)} onChange={(e) => setPk(e.target.checked ? [...pk, k.id] : pk.filter((x) => x !== k.id))} /><span className="flex-1"><b className="font-medium">{k.name}</b><span className="block text-xs text-mute">{tests.filter((t) => k.test_ids.includes(t.id)).map((t) => t.name).join(", ")}</span></span><span className="tabular-nums">{inr(k.price)}</span></label></li>)}</ul></fieldset>}
      <div><label className="label" htmlFor="tq">Tests</label><input id="tq" className="input mb-2" placeholder="Filter by name, code or category" value={q} onChange={(e) => setQ(e.target.value)} />
        <ul className="grid max-h-96 gap-1 overflow-auto sm:grid-cols-2">{shown.map((t) => <li key={t.id}><label className="flex cursor-pointer items-start gap-3 rounded-lg border border-line p-3 text-sm has-checked:border-leaf has-checked:bg-emerald-50"><input type="checkbox" className="mt-1 size-4 accent-leaf" checked={sel.includes(t.id) || inside.includes(t.id)} disabled={inside.includes(t.id)} onChange={(e) => setSel(e.target.checked ? [...sel, t.id] : sel.filter((x) => x !== t.id))} /><span className="flex-1"><b className="font-medium">{t.name}</b><span className="block text-xs text-mute">{t.code}, {t.sample_type}</span></span><span className="tabular-nums">{inr(t.price)}</span></label></li>)}</ul>{!shown.length && <p className="py-4 text-sm text-mute">No tests found.</p>}</div></section>
    <section className="card grid gap-4 lg:sticky lg:top-5"><ul className="grid gap-1 text-sm">{chosen.map((t) => <li key={t.id} className="flex justify-between gap-2"><span>{t.name}</span><span className="tabular-nums">{inr(t.price)}</span></li>)}{!chosen.length && <li className="text-mute">Choose at least one test.</li>}</ul>
      <label><span className="label">Discount %</span><input className="input" type="number" min="0" max="100" value={disc} onChange={(e) => setDisc(e.target.value)} /></label><label><span className="label">Remarks on report (optional)</span><input className="input" value={rem} onChange={(e) => setRem(e.target.value)} /></label>
      <p className="flex justify-between border-t border-line pt-3"><span>Total{total !== gross && <s className="ml-2 text-sm text-mute">{inr(gross)}</s>}</span><b className="text-xl">{inr(total)}</b></p>
      <PayRows pays={pay} set={setPay} total={total} /><Note r={r} /><button className="btn btn-go min-h-12 text-base" disabled={busy || !cust || !chosen.length} onClick={submit}>{busy ? "Saving…" : "Save booking"}</button></section></div>;
}

type PMed = Pick<Med, "id" | "name" | "pack_label" | "pack_size" | "gst_rate">;
export type PurchaseEdit = { id: string; supplier_id: string; bill_no: string; bill_date: string; lines: (Record<"batch_no" | "expiry" | "packs" | "free_packs" | "rate" | "mrp" | "gst_rate", string> & { med: PMed })[] };
export function PurchaseForm({ unitId, suppliers, today, edit }: { unitId: string; suppliers: { id: string; name: string }[]; today: string; edit?: PurchaseEdit }) {
  type L = { med: PMed; batch_no: string; expiry: string; packs: string; free_packs: string; rate: string; mrp: string; gst_rate: string };
  const router = useRouter(), s = useSearch<Med>("medicines"), [lines, set] = useState<L[]>(edit?.lines ?? []), [sup, setSup] = useState(edit?.supplier_id ?? ""), [no, setNo] = useState(edit?.bill_no ?? ""), [date, setDate] = useState(edit?.bill_date ?? today), [why, setWhy] = useState(""), [missing, setMissing] = useState<string[]>([]), [r, setR] = useState<Result>({}), [busy, start] = useTransition();
  const upd = (i: number, k: keyof L, v: string) => set(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const net = lines.reduce((a, l) => a + r2((Number(l.packs) || 0) * (Number(l.rate) || 0)), 0), tax = lines.reduce((a, l) => a + r2((Number(l.packs) || 0) * (Number(l.rate) || 0) * (Number(l.gst_rate) || 0) / 100), 0);
  const monthEnd = (m: string) => { const [y, mo] = m.split("-").map(Number); return `${m}-${String(new Date(y, mo, 0).getDate()).padStart(2, "0")}`; };
  const submit = () => start(async () => {
    if (lines.some((l) => !l.batch_no.trim() || !l.expiry || !l.packs || !l.rate || !l.mrp)) return setR({ error: "Fill the batch, expiry, packs, rate and MRP on every line." });
    if (lines.some((l) => Number(l.rate) > Number(l.mrp)) && !window.confirm("A purchase rate is higher than its MRP. Save anyway?")) return;
    const bill = { unit_id: unitId, supplier_id: sup || null, bill_no: no, bill_date: date, items: lines.map((l) => ({ medicine_id: l.med.id, batch_no: l.batch_no, expiry: monthEnd(l.expiry), packs: Number(l.packs), free_packs: Number(l.free_packs) || 0, rate: Number(l.rate), mrp: Number(l.mrp), gst_rate: Number(l.gst_rate) })) };
    const x = edit ? await fixPurchase(edit.id, bill, why) : await createPurchase(bill);
    setR(x); if (x.id) router.push("/purchases"); });
  const load = (file?: File) => file && start(async () => { const f = new FormData(); f.set("file", file); const x = await readBill(f); setMissing(x.missing ?? []); setR(x.error ? { error: x.error } : { ok: `${x.lines!.length} lines read. Check them against the paper bill before saving.` }); if (x.lines) set([...lines, ...x.lines]); });
  const scan = async (code: string) => { try { const m = await s.find(code); if (m.length === 1) pick(m[0]); else setR({ error: `No single medicine has the barcode "${code}".` }); } catch { setR({ error: "Search failed. Check your internet." }); } };
  const pick = (m: Med) => { set([...lines, { med: m, batch_no: "", expiry: "", packs: "", free_packs: "", rate: "", mrp: m.batches[0] ? String(m.batches[0].mrp) : "", gst_rate: String(m.gst_rate) }]); s.setQ(""); };
  const f: [keyof L, string, string][] = [["batch_no", "Batch no", "text"], ["expiry", "Expiry", "month"], ["packs", "Packs", "number"], ["free_packs", "Free", "number"], ["rate", "Rate/pack", "number"], ["mrp", "MRP/pack", "number"], ["gst_rate", "GST %", "number"]];
  return <section className="card grid gap-4"><div className="grid gap-3 sm:grid-cols-3"><label><span className="label">Supplier</span><select className="input" value={sup} onChange={(e) => setSup(e.target.value)}><option value="">Choose</option>{suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label><span className="label">Supplier bill no</span><input className="input" value={no} onChange={(e) => setNo(e.target.value)} /></label><label><span className="label">Bill date</span><input className="input" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} /></label></div>
    {!edit && <label><span className="label">Fill from the supplier&apos;s Excel file (optional)</span><input className="input" type="file" accept=".xlsx" onChange={(e) => { load(e.target.files?.[0]); e.target.value = ""; }} /></label>}
    {missing.length > 0 && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><b>Not in your medicine list, so not added:</b> {missing.join(", ")}. Add them under Inventory with the same name, or enter these lines by hand.</div>}
    <div className="relative"><label className="label" htmlFor="med">Add medicine</label><div className="flex gap-2"><input id="med" className="input" autoComplete="off" placeholder="Search the medicine list" value={s.q} onChange={(e) => s.setQ(e.target.value)} /><ScanButton onCode={scan} /></div>{s.state !== "idle" && <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-line bg-white shadow-lg">{s.rows.map((m) => <li key={m.id}><button type="button" className="w-full px-3 py-2.5 text-left text-sm hover:bg-wash" onClick={() => pick(m)}><b>{m.name}</b> <span className="text-mute">{m.pack_label} of {m.pack_size}</span></button></li>)}{s.state === "done" && !s.rows.length && <li className="px-3 py-2.5 text-sm text-mute">Not in your list. <Link className="link" href="/inventory/new">Add a medicine</Link></li>}</ul>}</div>
    <ul className="divide-y divide-line">{lines.map((l, i) => <li key={i} className="py-3"><p className="mb-2 flex justify-between"><b className="font-medium">{l.med.name}</b><button type="button" className="text-sm font-medium text-red-700" onClick={() => set(lines.filter((_, j) => j !== i))}>Remove</button></p><div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">{f.map(([k, t, ty]) => <label key={k}><span className="text-xs text-mute">{t}</span><input className="input" type={ty} placeholder={ty === "month" ? "YYYY-MM" : ""} min={ty === "number" ? 0 : undefined} step={k === "packs" || k === "free_packs" ? 1 : "0.01"} value={l[k] as string} onChange={(e) => upd(i, k, e.target.value)} /></label>)}</div></li>)}</ul>
    <p className="text-right">Net {inr(net)} + GST {inr(tax)} = <b className="text-lg">{inr(net + tax)}</b></p>{edit && <label><span className="label">Reason for the change <span className="text-red-700">*</span></span><input className="input" value={why} onChange={(e) => setWhy(e.target.value)} /></label>}<Note r={r} /><div><button className="btn btn-main" disabled={busy || !lines.length} onClick={submit}>{busy ? "Saving…" : edit ? "Save correction" : "Save purchase and add stock"}</button></div></section>;
}

type Rg = { g: string; amin?: number | string; amax?: number | string; lo?: number | string; hi?: number | string; text?: string };
type Calc = { f?: string; when?: string; dp?: number | string };
type Pm = { name: string; uom: string; ranges: Rg[]; calc?: Calc | null };
export function TestForm({ unitId, test }: { unitId: string; test?: { id: string; code: string; name: string; category: string; sample_type: string; method: string; price: number; active: boolean; test_params: Pm[] } }) {
  const router = useRouter(), [t, setT] = useState({ code: "", name: "", category: "Biochemistry", sample_type: "Serum", method: "", price: 0 as number | string, active: true, ...test }), [ps, setPs] = useState<Pm[]>(test?.test_params ?? [{ name: "", uom: "", ranges: [{ g: "A" }] }]), [r, setR] = useState<Result>({}), [busy, start] = useTransition();
  const P = (i: number, p: Partial<Pm>) => setPs(ps.map((x, j) => (j === i ? { ...x, ...p } : x))), G = (i: number, k: number, g: Partial<Rg>) => P(i, { ranges: ps[i].ranges.map((x, j) => (j === k ? { ...x, ...g } : x)) });
  const submit = () => start(async () => {
    if (!t.code.trim() || !t.name.trim() || ps.some((p) => !p.name.trim())) return setR({ error: "Enter the code, the test name and a name for every result line." });
    const n = (v: unknown) => (v === "" || v == null ? null : Number(v));
    const x = await saveTest({ ...t, unit_id: unitId, price: Number(t.price), params: ps.map((p) => ({ name: p.name, uom: p.uom, calc: p.calc?.f?.trim() ? { f: p.calc.f.trim(), when: p.calc.when?.trim() ?? "", dp: Math.min(6, Math.max(0, Math.round(Number(p.calc.dp ?? 1)) || 0)) } : null, ranges: p.ranges.map((g) => ({ g: g.g, amin: n(g.amin), amax: n(g.amax), lo: n(g.lo), hi: n(g.hi), text: g.text ?? "" })) })) }); setR(x); if (x.ok) router.push("/lab/tests"); });
  const top: [keyof typeof t, string, string][] = [["code", "Code", "text"], ["name", "Test name", "text"], ["category", "Department", "text"], ["sample_type", "Sample type", "text"], ["method", "Method", "text"], ["price", "Price (₹)", "number"]];
  return <section className="card grid gap-4"><div className="grid gap-3 sm:grid-cols-3">{top.map(([k, l, ty]) => <label key={k}><span className="label">{l}</span><input className="input" type={ty} min="0" value={t[k] as string} onChange={(e) => setT({ ...t, [k]: e.target.value })} /></label>)}</div>
    <h2 className="font-semibold">Result lines and normal ranges</h2><p className="-mt-3 text-sm text-mute">The first range that matches the patient&apos;s sex and age is used, so put the most specific range first.</p>
    {ps.map((p, i) => <fieldset key={i} className="rounded-lg border border-line p-3"><div className="mb-2 grid grid-cols-[1fr_7rem] gap-2 sm:grid-cols-[1fr_9rem_auto]"><input aria-label="Result name" className="input" placeholder="Result name" value={p.name} onChange={(e) => P(i, { name: e.target.value })} /><input aria-label="Unit" className="input" placeholder="Unit" value={p.uom} onChange={(e) => P(i, { uom: e.target.value })} /><button type="button" className="btn btn-sm" onClick={() => setPs(ps.filter((_, j) => j !== i))}>Remove line</button></div>
      {p.ranges.map((g, k) => <div key={k} className="mb-2 grid grid-cols-3 gap-2 sm:grid-cols-[7rem_repeat(4,1fr)_2fr_auto]"><select aria-label="Sex" className="input" value={g.g} onChange={(e) => G(i, k, { g: e.target.value })}><option value="A">Anyone</option><option value="M">Male</option><option value="F">Female</option></select>{([["amin", "Age from"], ["amax", "Age to"], ["lo", "Low"], ["hi", "High"], ["text", "Or text, e.g. Absent"]] as const).map(([f, l]) => <input key={f} aria-label={l} placeholder={l} className="input" type={f === "text" ? "text" : "number"} step="any" value={g[f] ?? ""} onChange={(e) => G(i, k, { [f]: e.target.value })} />)}<button type="button" className="btn btn-sm" onClick={() => P(i, { ranges: p.ranges.filter((_, j) => j !== k) })}>Remove</button></div>)}
      <button type="button" className="link text-sm" onClick={() => P(i, { ranges: [...p.ranges, { g: "A" }] })}>Add range</button>
      <details className="mt-2 text-sm" open={!!p.calc?.f}><summary className="link">Calculate this line</summary><p className="my-2 text-mute">Write other result names in curly brackets, for example {"{Total cholesterol} - {HDL cholesterol} - {Triglycerides} / 5"}. If the condition is not met, the value is typed by hand.</p><div className="grid gap-2 sm:grid-cols-[2fr_1fr_6rem]"><input aria-label="Formula" className="input" placeholder="Formula" value={p.calc?.f ?? ""} onChange={(e) => P(i, { calc: { ...p.calc, f: e.target.value } })} /><input aria-label="Only when" className="input" placeholder="Only when, e.g. {Triglycerides} <= 400" value={p.calc?.when ?? ""} onChange={(e) => P(i, { calc: { ...p.calc, when: e.target.value } })} /><input aria-label="Decimals" className="input" type="number" min="0" max="6" placeholder="Decimals" value={p.calc?.dp ?? 1} onChange={(e) => P(i, { calc: { ...p.calc, dp: e.target.value } })} /></div></details></fieldset>)}
    <div className="flex flex-wrap items-center gap-3"><button type="button" className="btn" onClick={() => setPs([...ps, { name: "", uom: "", ranges: [{ g: "A" }] }])}>Add result line</button>{test && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={t.active} onChange={(e) => setT({ ...t, active: e.target.checked })} />Available for booking</label>}</div>
    <Note r={r} /><div><button className="btn btn-main" disabled={busy} onClick={submit}>{busy ? "Saving…" : "Save test"}</button></div></section>;
}
