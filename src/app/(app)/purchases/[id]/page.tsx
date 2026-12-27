import { notFound } from "next/navigation";
import { PurchaseForm, type PurchaseEdit } from "@/components/billing";
import { ActionForm } from "@/components/client";
import { Badge, Card, Denied, Field, Head } from "@/components/ui";
import { cancelPurchase } from "@/lib/actions";
import { day, isUuid, today } from "@/lib/format";
import { db, me, must } from "@/lib/supabase";
export const metadata = { title: "Correct purchase" };
export default async function Page({ params }: PageProps<"/purchases/[id]">) {
  const { id } = await params, m = await me(), c = await db(); if (!m.store) return <Denied />; if (!isUuid(id)) notFound();
  const { data: p } = await c.from("purchases").select("*,suppliers(name),purchase_items(*,batches(batch_no,expiry),medicines(id,name,pack_label,pack_size,gst_rate))").eq("id", id).order("id", { referencedTable: "purchase_items" }).maybeSingle(); if (!p) notFound();
  if (p.status === "cancelled") return <><Head title={`Purchase ${p.bill_no}`} /><Card><Badge s="cancelled" /><p className="mt-2">{p.change_reason}</p></Card></>;
  const suppliers = must(await c.from("suppliers").select("id,name").order("name"));
  const lines = p.purchase_items.map((x: Record<string, never>) => { const b = x.batches as { batch_no: string; expiry: string }; return { med: x.medicines, batch_no: b.batch_no, expiry: b.expiry.slice(0, 7), packs: String(x.packs), free_packs: String(x.free_packs), rate: String(x.rate), mrp: String(x.mrp), gst_rate: String(x.gst_rate) }; });
  const edit: PurchaseEdit = { id, supplier_id: p.supplier_id, bill_no: p.bill_no, bill_date: p.bill_date, lines };
  return <><Head title={`Correct purchase ${p.bill_no}`} sub={`${p.suppliers?.name}, ${day(p.bill_date)}. Stock, cost and profit are updated to match.`} /><PurchaseForm unitId={m.store.id} suppliers={suppliers} today={today()} edit={edit} />
    <details className="card mt-4"><summary className="font-semibold text-red-700">Cancel this purchase</summary><div className="mt-3 max-w-md"><p className="mb-3 text-sm text-mute">Removes its stock. Only possible if none of it has been sold.</p><ActionForm action={cancelPurchase} submit="Cancel purchase" tone="btn-bad"><input type="hidden" name="id" value={id} /><Field label="Reason" name="reason" required /></ActionForm></div></details></>;
}
