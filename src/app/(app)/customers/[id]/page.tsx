import Link from "next/link";
import { notFound } from "next/navigation";
import { CustomerForm } from "@/components/forms";
import { Badge, Card, Head, Table } from "@/components/ui";
import { dateTime, day, inr, isUuid } from "@/lib/format";
import { db, me, must } from "@/lib/supabase";
export const metadata = { title: "Customer" };
export default async function Page({ params }: PageProps<"/customers/[id]">) {
  const { id } = await params, m = await me(), c = await db(); if (!isUuid(id)) notFound();
  const { data: x } = await c.from("customers").select("*").eq("id", id).maybeSingle(); if (!x) notFound();
  const [inv, bk, pay] = await Promise.all([c.from("invoices").select("id,number,kind,total,returned,due,status,created_at").eq("customer_id", id).order("created_at", { ascending: false }).limit(200), c.from("bookings").select("id,number,status,created_at,results(test_name)").eq("customer_id", id).order("created_at", { ascending: false }).limit(200),
    c.from("payments").select("id,amount,mode,created_at,invoices!inner(number,customer_id)").eq("invoices.customer_id", id).order("created_at", { ascending: false }).limit(200)]).then((r) => [must(r[0]), must(r[1]), must(r[2])] as const);
  const due = inv.reduce((a, i) => a + i.due, 0), spent = inv.filter((i) => i.status === "final").reduce((a, i) => a + i.total - i.returned, 0);
  return <><Head title={x.name} sub={`${x.code}, added ${day(x.created_at)}. Spent ${inr(spent)}${due > 0 ? `, owes ${inr(due)}` : ""}`} />
    <div className="grid items-start gap-4 lg:grid-cols-2"><Card title="Details"><CustomerForm c={x} /></Card><div className="grid min-w-0 gap-4">
      <Card title="Bills"><Table count={inv.length} empty="No bills yet." head={["Bill", "Date", ["Total"], "Status"]}>{inv.map((i) => <tr key={i.id}><td><Link className="link" href={`/invoices/${i.id}`}>{i.number}</Link></td><td>{day(i.created_at)}</td><td className="n">{inr(i.total)}</td><td><Badge s={i.status === "cancelled" ? "cancelled" : i.due > 0 ? "due" : "paid"} /></td></tr>)}</Table></Card>
      {m.lab && <Card title="Lab tests"><Table count={bk.length} empty="No lab bookings yet." head={["Booking", "Tests", "Date", "Status"]}>{bk.map((b) => <tr key={b.id}><td><Link className="link" href={`/lab/${b.id}`}>{b.number}</Link></td><td>{[...new Set(b.results.map((r) => r.test_name))].join(", ")}</td><td>{day(b.created_at)}</td><td><Badge s={b.status} /></td></tr>)}</Table></Card>}
      <Card title="Payments"><Table count={pay.length} empty="No payments yet." head={["Date", "Bill", "Mode", ["Amount"]]}>{pay.map((p) => <tr key={p.id}><td>{dateTime(p.created_at)}</td><td>{(p.invoices as unknown as { number: string }).number}</td><td className="uppercase">{p.mode}</td><td className="n">{inr(p.amount)}</td></tr>)}</Table></Card></div></div></>;
}
