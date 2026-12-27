import Link from "next/link";
import { Card, Head, Pager, Search, Table, pageNo, range } from "@/components/ui";
import { term } from "@/lib/format";
import { db, me } from "@/lib/supabase";
export const metadata = { title: "Customers" };
export default async function Page({ searchParams }: PageProps<"/customers">) {
  await me(); const sp = await searchParams, q = term(sp.q), g = String(sp.gender ?? ""), page = pageNo(sp.page);
  let x = (await db()).from("customers").select("*", { count: "exact" });
  if (q) x = x.or(`name.ilike."%${q}%",phone.like."${q}%",code.ilike."${q}%"`); if (["M", "F", "O"].includes(g)) x = x.eq("gender", g);
  const { data, count, error } = await x.order("created_at", { ascending: false }).range(...range(page)); if (error) throw new Error(error.message);
  return <><Head title="Customers and patients" sub={`${count} records`}><Link className="btn btn-main" href="/customers/new">Add customer</Link></Head><Search q={q} placeholder="Name, phone or ID"><select name="gender" className="input w-auto" defaultValue={g} aria-label="Gender"><option value="">Any gender</option><option value="F">Female</option><option value="M">Male</option><option value="O">Other</option></select></Search>
    <Card><Table count={data.length} empty="No customers match." head={["Name", "ID", "Phone", "Age", "Gender", "Address"]}>{data.map((c) => <tr key={c.id}><td><Link className="link" href={`/customers/${c.id}`}>{c.name}</Link></td><td>{c.code}</td><td>{c.phone}</td><td>{c.age}</td><td>{c.gender}</td><td>{c.address}</td></tr>)}</Table><Pager page={page} total={count ?? 0} query={{ q, gender: g }} /></Card></>;
}
