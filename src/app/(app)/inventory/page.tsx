import Link from "next/link";
import { ActionForm } from "@/components/client";
import { Badge, Card, Denied, Head, Pager, Search, Table, pageNo, range } from "@/components/ui";
import { importMedicines } from "@/lib/actions";
import { expiry, inr, packs, term, today } from "@/lib/format";
import { db, me } from "@/lib/supabase";
export const metadata = { title: "Inventory" };
export default async function Page({ searchParams }: PageProps<"/inventory">) {
  const m = await me(); if (!m.store) return <Denied />;
  const sp = await searchParams, q = term(sp.q), page = pageNo(sp.page), now = today();
  let x = (await db()).from("medicines").select("*,batches(qty,expiry,mrp)", { count: "exact" }); if (q) x = x.or(`name.ilike."%${q}%",generic.ilike."%${q}%",manufacturer.ilike."%${q}%",barcode.eq."${q}"`);
  const { data, count, error } = await x.order("name").range(...range(page)); if (error) throw new Error(error.message);
  return <><Head title="Inventory" sub={`${count} medicines`}><Link className="btn" href="/purchases/new">Add stock</Link><Link className="btn btn-main" href="/inventory/new">Add medicine</Link></Head><Search q={q} placeholder="Name, generic, maker or barcode" />
    <Card><Table count={data.length} empty="No medicines match." head={["Medicine", "Schedule", "Rack", ["Stock"], ["MRP"], "Next expiry", ""]}>{data.map((d) => { const b = (d.batches as { qty: number; expiry: string; mrp: number }[]).filter((z) => z.qty > 0).sort((a, z) => a.expiry.localeCompare(z.expiry)), ok = b.filter((z) => z.expiry > now), n = ok.reduce((a, z) => a + z.qty, 0); return <tr key={d.id}><td><Link className="link" href={`/inventory/${d.id}`}>{d.name}</Link><span className="block text-xs text-mute">{d.generic}</span></td><td>{d.schedule}</td><td>{d.rack}</td><td className="n">{packs(n, d.pack_size, d.pack_label)}</td><td className="n">{ok[0] && inr(ok[0].mrp)}</td><td>{expiry(b[0]?.expiry)}</td><td className="space-x-1">{!d.active ? <Badge s="Stopped" /> : n <= d.reorder_level && <Badge s={n ? "Low" : "Out"} tone={n ? "warn" : "bad"} />}{b.length > ok.length && <Badge s="Expired stock" tone="bad" />}</td></tr>; })}</Table><Pager page={page} total={count ?? 0} query={{ q }} /></Card>
    <details className="card mt-4"><summary className="font-semibold">Import medicines from Excel</summary><div className="mt-3 max-w-xl"><p className="mb-3 text-sm text-mute">Use an .xlsx file with a heading row: Name, Generic, Manufacturer, Pack type, Pack size, HSN, GST %, Schedule, Reorder level, Rack, Barcode. Only Name is required. Existing medicines are left unchanged.</p><ActionForm action={importMedicines} submit="Import"><input aria-label="Excel file" className="input" type="file" name="file" accept=".xlsx" required /></ActionForm></div></details></>;
}
