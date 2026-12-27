import Link from "next/link";
import { DayChart, type DayRow } from "@/components/chart";
import { Badge, Card, Head } from "@/components/ui";
import { day, expiry, inr, today } from "@/lib/format";
import { db, me, must } from "@/lib/supabase";
export const metadata = { title: "Dashboard" };

const Tile = ({ label, value, href, note }: { label: string; value: string | number; href?: string; note?: string }) => {
  const body = <><p className="text-sm text-mute">{label}</p><p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>{note && <p className="mt-0.5 text-xs text-mute">{note}</p>}</>;
  return href ? <Link href={href} className="card block hover:border-brand">{body}</Link> : <div className="card">{body}</div>;
};
export default async function Dashboard() {
  const m = await me(), d = must(await (await db()).rpc("dashboard"));
  const units = d.units as { id: string; kind: string; name: string; today: number; month: number }[], sum = (k: "today" | "month") => units.reduce((a, u) => a + u[k], 0);
  return <>
    <Head title="Dashboard" sub={day(today())}>{m.store && <Link className="btn btn-main" href="/billing">New bill</Link>}{m.lab && <Link className="btn btn-go" href="/lab/new">New lab booking</Link>}</Head>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Tile label="Today's sales" value={inr(sum("today"))} /><Tile label="This month" value={inr(sum("month"))} />
      {units.length > 1 && units.map((u) => <Tile key={u.id} label={u.kind === "store" ? "Medical store, this month" : "Pathology, this month"} value={inr(u.month)} note={`Today ${inr(u.today)}`} />)}
      <Tile label="Pending payments" value={inr(d.due)} note={`${d.due_count} bills`} href="/invoices?show=due" /><Tile label="Customers" value={d.customers} href="/customers" />
      {m.lab && <><Tile label="Lab bookings today" value={d.bookings_today} href="/lab" /><Tile label="Reports to verify" value={d.to_verify} href="/lab?status=entered" /></>}
    </div>
    <div className="mt-4 grid gap-4 lg:grid-cols-3">
      <Card title="Net sales, last 14 days" className="lg:col-span-3"><DayChart rows={d.days as DayRow[]} store={!!m.store} lab={!!m.lab} /></Card>
      {m.store && <>
        <Card title={`Low stock (${d.low_count})`} className="lg:col-span-1" action={<Link className="link text-sm" href="/reports?kind=low_stock">See all</Link>}><ul className="divide-y divide-line text-sm">{d.low.map((x: { id: string; name: string; qty: number; reorder_level: number }) => <li key={x.id} className="flex justify-between gap-3 py-2"><Link className="link" href={`/inventory/${x.id}`}>{x.name}</Link><span className="whitespace-nowrap">{x.qty} left of {x.reorder_level}</span></li>)}{!d.low.length && <li className="py-3 text-mute">Everything is above its reorder level.</li>}</ul></Card>
        <Card title={`Expiring within 90 days (${d.expiry_count})`} className="lg:col-span-2" action={<Link className="link text-sm" href="/reports?kind=expiry">See all</Link>}><ul className="divide-y divide-line text-sm">{d.expiry.map((x: { id: string; name: string; batch_no: string; expiry: string; qty: number }) => <li key={x.id + x.batch_no} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2"><Link className="link" href={`/inventory/${x.id}`}>{x.name}</Link><span className="flex items-center gap-2">Batch {x.batch_no}, {x.qty} units, {expiry(x.expiry)} {x.expiry <= today() ? <Badge s="Expired" tone="bad" /> : <Badge s="Expiring" tone="warn" />}</span></li>)}{!d.expiry.length && <li className="py-3 text-mute">No stock expires in the next 90 days.</li>}</ul></Card></>}
    </div></>;
}
