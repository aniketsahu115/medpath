import { BookingForm } from "@/components/billing";
import { Denied, Head } from "@/components/ui";
import { db, me, must } from "@/lib/supabase";
export const metadata = { title: "New lab booking" };
export default async function Page() {
  const m = await me(); if (!m.lab) return <Denied />; const c = await db();
  const [t, d, k] = await Promise.all([c.from("tests").select("id,code,name,category,price,sample_type").eq("active", true).order("name"), c.from("doctors").select("name").order("name").limit(500), c.from("packages").select("id,name,price,test_ids").eq("active", true).order("name")]);
  return <><Head title="New lab booking" sub={m.lab.name} /><BookingForm unitId={m.lab.id} tests={must(t)} doctors={must(d)} packages={must(k)} /></>;
}
