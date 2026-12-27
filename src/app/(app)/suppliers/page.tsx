import { SupplierForm } from "@/components/forms";
import { Card, Denied, Head } from "@/components/ui";
import { db, me, must } from "@/lib/supabase";
export const metadata = { title: "Suppliers" };
export default async function Page() {
  if (!(await me()).store) return <Denied />; const s = must(await (await db()).from("suppliers").select("*").order("name"));
  return <><Head title="Suppliers" /><div className="grid items-start gap-4 lg:grid-cols-2"><Card title="Add supplier"><SupplierForm /></Card><div className="grid gap-2">{s.map((x) => <details key={x.id} className="card"><summary><b>{x.name}</b> <span className="text-sm text-mute">{x.phone}</span></summary><div className="mt-3"><SupplierForm s={x} /></div></details>)}</div></div></>;
}
