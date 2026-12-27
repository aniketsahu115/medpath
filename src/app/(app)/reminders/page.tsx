import Link from "next/link";
import { ShareButton } from "@/components/client";
import { Card, Head, Table } from "@/components/ui";
import { day, inr } from "@/lib/format";
import { db, me, must } from "@/lib/supabase";
export const metadata = { title: "Reminders" };
type R = { id: string; number: string; customer_id: string; name: string; phone: string | null; ok: boolean; due: number; created_at: string; last: string | null; refill_on: string };
const Send = ({ r, kind }: { r: R; kind: "due" | "refill" }) => r.ok && r.phone ? <ShareButton kind={kind} id={r.id} api={false} /> : <Link className="link text-sm" href={`/customers/${r.customer_id}`}>{r.phone ? "Consent needed" : "Add phone number"}</Link>;
export default async function Page() {
  const m = await me(), d = must(await (await db()).rpc("reminders")) as { due: R[]; refill: R[] };
  return <><Head title="Reminders" sub="Nothing is sent automatically. You choose who to remind." /><div className="grid items-start gap-4 lg:grid-cols-2">
    <Card title={`Payments pending (${d.due.length})`}><Table count={d.due.length} empty="No customer owes anything." head={["Customer", ["Due"], ""]}>{d.due.map((r) => <tr key={r.id}><td>{r.name}<span className="block text-xs text-mute"><Link className="link" href={`/invoices/${r.id}`}>{r.number}</Link>, {day(r.created_at)}{r.last && `. Reminded ${day(r.last)}`}</span></td><td className="n">{inr(r.due)}</td><td><Send r={r} kind="due" /></td></tr>)}</Table></Card>
    {m.store && <Card title={`Refills coming up (${d.refill.length})`}><Table count={d.refill.length} empty="No refills due in the next 3 days. Set a refill date on a customer's bill." head={["Customer", "Refill on", ""]}>{d.refill.map((r) => <tr key={r.id}><td>{r.name}<span className="block text-xs text-mute"><Link className="link" href={`/invoices/${r.id}`}>{r.number}</Link></span></td><td>{day(r.refill_on)}</td><td><Send r={r} kind="refill" /></td></tr>)}</Table></Card>}</div></>;
}
