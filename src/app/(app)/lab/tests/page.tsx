import Link from "next/link";
import { Badge, Card, Denied, Head, Search, Table } from "@/components/ui";
import { inr, term } from "@/lib/format";
import { db, me, must } from "@/lib/supabase";
export const metadata = { title: "Test catalogue" };
export default async function Page({ searchParams }: PageProps<"/lab/tests">) {
  if (!(await me()).lab) return <Denied />; const q = term((await searchParams).q); let x = (await db()).from("tests").select("*,test_params(name)"); if (q) x = x.or(`name.ilike."%${q}%",code.ilike."%${q}%",category.ilike."%${q}%"`); const t = must(await x.order("category").order("name"));
  return <><Head title="Test catalogue" sub={`${t.length} tests`}><Link className="btn btn-main" href="/lab/tests/new">Add test</Link></Head><Search q={q} placeholder="Name, code or department" /><Card><Table count={t.length} empty="No tests match." head={["Test", "Code", "Department", "Sample", ["Results"], ["Price"], ""]}>{t.map((r) => <tr key={r.id}><td><Link className="link" href={`/lab/tests/${r.id}`}>{r.name}</Link></td><td>{r.code}</td><td>{r.category}</td><td>{r.sample_type}</td><td className="n">{r.test_params.length}</td><td className="n">{inr(r.price)}</td><td>{!r.active && <Badge s="Stopped" />}</td></tr>)}</Table></Card></>;
}
