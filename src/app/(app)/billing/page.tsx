import { SaleForm } from "@/components/billing";
import { Denied, Head } from "@/components/ui";
import { db, me, must } from "@/lib/supabase";
export const metadata = { title: "New bill" };
export default async function Page() {
  const m = await me(); if (!m.store) return <Denied />;
  const doctors = must(await (await db()).from("doctors").select("name,address").order("name").limit(500));
  return <><Head title="New bill" sub={m.store.name} /><SaleForm unitId={m.store.id} gst={m.store.gst_mode === "regular"} doctors={doctors} /></>;
}
