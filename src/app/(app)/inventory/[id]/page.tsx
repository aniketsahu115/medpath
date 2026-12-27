import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/client";
import { MedicineForm } from "@/components/forms";
import { Badge, Card, Field, Head, Select, Table } from "@/components/ui";
import { adjustStock } from "@/lib/actions";
import { dateTime, expiry, inr, isUuid, packs, today } from "@/lib/format";
import { db, me, must } from "@/lib/supabase";
export const metadata = { title: "Medicine" };
const why: Record<string, string> = { purchase: "Purchase", sale: "Sale", sale_return: "Customer return", cancel: "Bill cancelled", damage: "Damaged", expired: "Expired", count: "Stock count", supplier_return: "Returned to supplier", purchase_fix: "Purchase corrected" };
export default async function Page({ params }: PageProps<"/inventory/[id]">) {
  await me(); const { id } = await params, c = await db(); if (!isUuid(id)) notFound();
  const { data: m } = await c.from("medicines").select("*").eq("id", id).maybeSingle(); if (!m) notFound();
  const [b, mv, sub] = await Promise.all([c.from("batches").select("*").eq("medicine_id", id).order("expiry"), c.from("stock_moves").select("*,batches(batch_no)").eq("medicine_id", id).order("id", { ascending: false }).limit(50), m.generic ? c.from("medicines").select("id,name,batches(qty)").ilike("generic", m.generic.replace(/[%_\\]/g, "\\$&")).neq("id", id).eq("active", true).limit(10) : null]);
  const batches = must(b), moves = must(mv), subs = sub ? must(sub) : [];
  return <><Head title={m.name} sub={[m.generic, m.manufacturer].filter(Boolean).join(", ")}><Link className="btn" href="/purchases/new">Add stock</Link></Head><div className="grid items-start gap-4 lg:grid-cols-[1fr_22rem]"><div className="grid min-w-0 gap-4">
    <Card title="Batches"><Table count={batches.length} empty="No stock yet. Add a purchase to receive some." head={["Batch", "Expiry", ["In stock"], ["MRP"], ""]}>{batches.map((x) => <tr key={x.id}><td>{x.batch_no}</td><td>{expiry(x.expiry)}</td><td className="n">{packs(x.qty, m.pack_size, m.pack_label)}</td><td className="n">{inr(x.mrp)}</td><td>{x.qty > 0 && x.expiry <= today() && <Badge s="Expired" tone="bad" />}</td></tr>)}</Table></Card>
    <Card title="Stock history"><Table count={moves.length} empty="Nothing yet." head={["Date", "Reason", "Batch", ["Units"]]}>{moves.map((x) => <tr key={x.id}><td>{dateTime(x.created_at)}</td><td>{why[x.reason]}<span className="block text-xs text-mute">{x.note}</span></td><td>{x.batches?.batch_no}</td><td className="n">{x.delta > 0 ? `+${x.delta}` : x.delta}</td></tr>)}</Table></Card><details className="card"><summary className="font-semibold">Edit medicine</summary><div className="mt-3"><MedicineForm m={m} /></div></details></div>
    <div className="grid gap-4"><Card title="Adjust stock">{batches.length ? <ActionForm action={adjustStock} submit="Update stock" reset><Select label="Batch" name="batch" value={batches[0].id} options={batches.map((x) => [x.id, `${x.batch_no}, ${x.qty} units`])} /><Select label="Reason" name="reason" value="damage" options={[["damage", "Damaged"], ["expired", "Expired, removed"], ["supplier_return", "Returned to supplier"], ["count", "Count: fewer than shown"], ["count_add", "Count: more than shown"]]} /><Field label="Units" name="qty" type="number" min={1} required /><Field label="Note" name="note" required /></ActionForm> : <p className="text-sm text-mute">Available once there is stock.</p>}</Card>
    {subs.length > 0 && <Card title="Substitutes"><ul className="text-sm">{subs.map((s) => <li key={s.id} className="flex justify-between py-1"><Link className="link" href={`/inventory/${s.id}`}>{s.name}</Link><span>{s.batches.reduce((a, z) => a + z.qty, 0)} units</span></li>)}</ul></Card>}</div></div></>;
}
