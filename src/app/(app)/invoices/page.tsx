import Link from "next/link";
import { Badge, Card, Head, Pager, Search, Table, pageNo, range } from "@/components/ui";
import { dateTime, inr, term } from "@/lib/format";
import { db, me } from "@/lib/supabase";
export const metadata = { title: "Bills" };
export default async function Page({ searchParams }: PageProps<"/invoices">) {
  const sp = await searchParams, m = await me(), q = term(sp.q), page = pageNo(sp.page), show = String(sp.show ?? "");
  let x = (await db()).from("invoices").select("id,number,kind,customer_name,customer_phone,total,returned,due,status,created_at", { count: "exact" });
  if (q) x = x.or(`number.ilike."%${q}%",customer_name.ilike."%${q}%",customer_phone.like."${q}%"`);
  if (show === "due") x = x.gt("due", 0); if (show === "sale" || show === "lab") x = x.eq("kind", show); if (show === "cancelled") x = x.eq("status", "cancelled");
  const { data, count, error } = await x.order("created_at", { ascending: false }).range(...range(page)); if (error) throw new Error(error.message);
  return <><Head title="Bills" sub={`${count} records`} />
    <Search q={q} placeholder="Bill no, name or phone"><select name="show" className="input w-auto" defaultValue={show} aria-label="Filter"><option value="">All bills</option><option value="due">Payment due</option>{m.units.length > 1 && <><option value="sale">Medical</option><option value="lab">Pathology</option></>}<option value="cancelled">Cancelled</option></select></Search>
    <Card><Table count={data.length} empty="No bills match." head={["Bill", "Customer", "Date", ["Total"], ["Due"], "Status"]}>{data.map((i) => <tr key={i.id}><td><Link className="link whitespace-nowrap" href={`/invoices/${i.id}`}>{i.number}</Link></td><td>{i.customer_name}<span className="block text-xs text-mute">{i.customer_phone}</span></td><td className="whitespace-nowrap">{dateTime(i.created_at)}</td><td className="n">{inr(i.total)}</td><td className="n">{i.due > 0 ? inr(i.due) : ""}</td><td><Badge s={i.status === "cancelled" ? "cancelled" : i.due > 0 ? "due" : "paid"} /></td></tr>)}</Table><Pager page={page} total={count ?? 0} query={{ q, show }} /></Card></>;
}
