import Link from "next/link";
import { Badge, Card, Head, Pager, Table, pageNo, range } from "@/components/ui";
import { dateTime } from "@/lib/format";
import { db, me } from "@/lib/supabase";
export const metadata = { title: "WhatsApp history" };
export default async function Page({ searchParams }: PageProps<"/messages">) {
  await me(); const page = pageNo((await searchParams).page); const { data, count, error } = await (await db()).from("messages").select("*,customers(name)", { count: "exact" }).order("created_at", { ascending: false }).range(...range(page)); if (error) throw new Error(error.message);
  return <><Head title="WhatsApp history" sub="Delivery status is available only for messages sent automatically" /><Card><Table count={data.length} empty="Nothing has been shared yet. Open a bill or report to send it." head={["Date", "Customer", "Phone", "Sent", "Status"]}>{data.map((x) => <tr key={x.id}><td className="whitespace-nowrap">{dateTime(x.created_at)}</td><td>{x.customers?.name}</td><td>{x.phone}</td><td><Link className="link first-letter:uppercase inline-block" href={x.kind === "report" ? `/lab/${x.ref_id}` : `/invoices/${x.ref_id}`}>{({ due: "Payment reminder", refill: "Refill reminder" } as Record<string, string>)[x.kind] ?? x.kind}</Link></td><td><Badge s={x.status} />{x.error && <span className="block text-xs text-red-700">{x.error}</span>}</td></tr>)}</Table><Pager page={page} total={count ?? 0} query={{}} /></Card></>;
}
