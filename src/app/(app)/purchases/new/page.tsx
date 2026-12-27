import Link from "next/link";
import { PurchaseForm } from "@/components/billing";
import { Card, Denied, Head } from "@/components/ui";
import { today } from "@/lib/format";
import { db, me, must } from "@/lib/supabase";
export const metadata = { title: "New purchase" };
export default async function Page() {
  const m = await me(); if (!m.store) return <Denied />; const s = must(await (await db()).from("suppliers").select("id,name").order("name"));
  return <><Head title="New purchase" sub="Enter the supplier's bill to receive stock" />{s.length ? <PurchaseForm unitId={m.store.id} suppliers={s} today={today()} /> : <Card><p>Add a supplier first. <Link className="link" href="/suppliers">Go to suppliers</Link></p></Card>}</>;
}
