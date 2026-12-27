import Link from "next/link";
import { Badge, Card, Denied, Head, Pager, Table, pageNo, range } from "@/components/ui";
import { day, inr } from "@/lib/format";
import { db, me } from "@/lib/supabase";
export const metadata = { title: "Purchases" };
export default async function Page({ searchParams }: PageProps<"/purchases">) {
  if (!(await me()).store) return <Denied />; const page = pageNo((await searchParams).page);
  const { data, count, error } = await (await db()).from("purchases").select("*,suppliers(name),purchase_items(packs,free_packs,medicines(name))", { count: "exact" }).order("bill_date", { ascending: false }).range(...range(page)); if (error) throw new Error(error.message);
  return <><Head title="Purchases" sub={`${count} supplier bills`}><Link className="btn" href="/suppliers">Suppliers</Link><Link className="btn btn-main" href="/purchases/new">New purchase</Link></Head><Card><Table count={data.length} empty="No purchases yet." head={["Date", "Supplier", "Bill no", "Medicines", ["Total"], ""]}>{data.map((p) => <tr key={p.id}><td className="whitespace-nowrap">{day(p.bill_date)}</td><td>{p.suppliers?.name}</td><td>{p.bill_no}</td><td><details><summary className="link">{p.purchase_items.length} items</summary><ul>{p.purchase_items.map((x: { packs: number; free_packs: number; medicines: { name: string } }, i: number) => <li key={i}>{x.medicines.name}: {x.packs}{x.free_packs > 0 && ` + ${x.free_packs} free`}</li>)}</ul></details></td><td className="n">{inr(p.total)}</td><td>{p.status === "cancelled" ? <><Badge s="cancelled" /><span className="block text-xs text-mute">{p.change_reason}</span></> : <Link className="link" href={`/purchases/${p.id}`}>Correct</Link>}</td></tr>)}</Table><Pager page={page} total={count ?? 0} query={{}} /></Card></>;
}
