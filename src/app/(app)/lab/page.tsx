import Link from "next/link";
import { Badge, Card, Denied, Head, Pager, Search, Table, pageNo, range } from "@/components/ui";
import { SAMPLE_STEPS, dateTime, term } from "@/lib/format";
import { db, me } from "@/lib/supabase";
export const metadata = { title: "Lab bookings" };
export default async function Page({ searchParams }: PageProps<"/lab">) {
  if (!(await me()).lab) return <Denied />; const sp = await searchParams, q = term(sp.q), st = String(sp.status ?? ""), page = pageNo(sp.page);
  let x = (await db()).from("bookings").select("id,number,sample_no,status,created_at,referred_by,customers!inner(name,phone),results(test_name)", { count: "exact" });
  if (/^(B\d|S\d)/i.test(q)) x = x.or(`number.ilike."%${q}%",sample_no.ilike."%${q}%"`); else if (/^\d+$/.test(q)) x = x.like("customers.phone", `${q}%`); else if (q) x = x.ilike("customers.name", `%${q}%`);
  if (st) x = x.eq("status", st);
  const { data, count, error } = await x.order("created_at", { ascending: false }).range(...range(page)); if (error) throw new Error(error.message);
  return <><Head title="Lab bookings" sub={`${count} records`}><Link className="btn btn-go" href="/lab/new">New booking</Link></Head><Search q={q} placeholder="Patient, phone, booking or sample no"><select name="status" className="input w-auto" defaultValue={st} aria-label="Status"><option value="">Any status</option>{[...SAMPLE_STEPS, "cancelled"].map((s) => <option key={s} value={s}>{s === "entered" ? "Awaiting verification" : s[0].toUpperCase() + s.slice(1)}</option>)}</select></Search>
    <Card><Table count={data.length} empty="No bookings match." head={["Booking", "Patient", "Tests", "Sample", "Booked", "Status"]}>{data.map((b) => { const c = b.customers as unknown as { name: string; phone: string }; return <tr key={b.id}><td><Link className="link whitespace-nowrap" href={`/lab/${b.id}`}>{b.number}</Link></td><td>{c.name}<span className="block text-xs text-mute">{c.phone}</span></td><td>{[...new Set(b.results.map((r) => r.test_name))].join(", ")}</td><td className="whitespace-nowrap">{b.sample_no}</td><td className="whitespace-nowrap">{dateTime(b.created_at)}</td><td><Badge s={b.status} /></td></tr>; })}</Table><Pager page={page} total={count ?? 0} query={{ q, status: st }} /></Card></>;
}
