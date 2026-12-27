import { DoctorForm } from "@/components/forms";
import { Card, Head, Pager, Search, pageNo, range } from "@/components/ui";
import { term } from "@/lib/format";
import { db, me } from "@/lib/supabase";
export const metadata = { title: "Doctors" };
export default async function Page({ searchParams }: PageProps<"/doctors">) {
  await me(); const sp = await searchParams, q = term(sp.q), page = pageNo(sp.page);
  let x = (await db()).from("doctors").select("*", { count: "exact" }); if (q) x = x.or(`name.ilike."%${q}%",phone.like."${q}%",reg_no.ilike."%${q}%"`);
  const { data, count, error } = await x.order("name").range(...range(page)); if (error) throw new Error(error.message);
  return <><Head title="Doctors" sub="Prescribers and referring doctors, offered when you bill or book" /><Search q={q} placeholder="Name, phone or registration no" />
    <div className="grid items-start gap-4 lg:grid-cols-2"><Card title="Add doctor"><DoctorForm /></Card><div className="grid gap-2">{data.map((d) => <details key={d.id} className="card"><summary><b>{d.name}</b> <span className="text-sm text-mute">{[d.phone, d.reg_no && `Reg. ${d.reg_no}`, d.address].filter(Boolean).join(", ")}</span></summary><div className="mt-3"><DoctorForm d={d} /></div></details>)}{!data.length && <p className="card text-sm text-mute">No doctors match.</p>}<Pager page={page} total={count ?? 0} query={{ q }} /></div></div></>;
}
