import { Card, Denied, Head, Pager, Table, pageNo, range } from "@/components/ui";
import { dateTime } from "@/lib/format";
import { db, me, must } from "@/lib/supabase";
export const metadata = { title: "Audit log" };
type J = Record<string, unknown> | null;
const diff = (a: J, b: J) => Object.keys(b ?? a ?? {}).filter((k) => a && b ? JSON.stringify(a[k]) !== JSON.stringify(b[k]) : ["name", "number", "amount", "total", "qty", "status", "bill_no", "value"].includes(k)).slice(0, 8).map((k) => `${k.replaceAll("_", " ")}: ${a && b ? `${a[k] ?? "empty"} → ${b[k] ?? "empty"}` : (b ?? a)![k]}`).join("; ");
export default async function Page({ searchParams }: PageProps<"/audit">) {
  if ((await me()).role !== "owner") return <Denied />; const sp = await searchParams, page = pageNo(sp.page), t = String(sp.t ?? "").replace(/[^a-z_]/g, ""), c = await db(), who = new Map(must(await c.from("members").select("user_id,name")).map((x) => [x.user_id, x.name]));
  let x = c.from("audit_logs").select("*", { count: "exact" }); if (t) x = x.eq("table_name", t); const { data, count, error } = await x.order("id", { ascending: false }).range(...range(page)); if (error) throw new Error(error.message);
  return <><Head title="Audit log" sub="Who changed what, and when. Entries cannot be edited or deleted." /><form className="mb-4 flex gap-2"><select name="t" className="input w-auto" defaultValue={t} aria-label="Record type"><option value="">All records</option>{["invoices", "payments", "returns", "batches", "purchases", "purchase_items", "medicines", "customers", "doctors", "bookings", "results", "lab_reports", "tests", "packages", "expenses", "members", "units", "closings"].map((k) => <option key={k} value={k}>{k.replace("_", " ")}</option>)}</select><button className="btn">Filter</button></form>
    <Card><Table count={data.length} empty="No changes recorded." head={["When", "Who", "Record", "Change"]}>{data.map((r) => <tr key={r.id}><td className="whitespace-nowrap">{dateTime(r.at)}</td><td>{who.get(r.user_id) ?? "System"}</td><td className="whitespace-nowrap">{r.table_name.replace("_", " ")}, {r.action}</td><td className="max-w-md text-xs break-words">{diff(r.old_data, r.new_data)}</td></tr>)}</Table><Pager page={page} total={count ?? 0} query={{ t }} /></Card></>;
}
