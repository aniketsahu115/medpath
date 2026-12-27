import { ActButton, ActionForm } from "@/components/client";
import { Card, Field, Head, Pager, Select, Table, pageNo, range } from "@/components/ui";
import { addExpense, deleteExpense } from "@/lib/actions";
import { day, inr, today } from "@/lib/format";
import { db, me } from "@/lib/supabase";
export const metadata = { title: "Expenses" };
export default async function Page({ searchParams }: PageProps<"/expenses">) {
  const m = await me(), page = pageNo((await searchParams).page); const { data, count, error } = await (await db()).from("expenses").select("*,units(name)", { count: "exact" }).order("spent_on", { ascending: false }).range(...range(page)); if (error) throw new Error(error.message);
  return <><Head title="Expenses" /><div className="grid items-start gap-4 lg:grid-cols-[20rem_1fr]"><Card title="Add expense"><ActionForm action={addExpense} submit="Add expense" reset><Select label="For" name="unit_id" value={m.units[0].id} options={m.units.map((u) => [u.id, u.name])} /><Field label="Category" name="category" list="cats" required /><datalist id="cats">{["Rent", "Salary", "Electricity", "Reagents", "Transport", "Maintenance", "Other"].map((x) => <option key={x} value={x} />)}</datalist><Field label="Amount" name="amount" type="number" min="0.01" step="0.01" required /><Field label="Date" name="spent_on" type="date" max={today()} value={today()} required /><Field label="Note" name="note" /></ActionForm></Card>
    <Card title="Recorded expenses"><Table count={data.length} empty="No expenses yet." head={["Date", "Category", "For", ["Amount"], ""]}>{data.map((e) => <tr key={e.id}><td className="whitespace-nowrap">{day(e.spent_on)}</td><td>{e.category}<span className="block text-xs text-mute">{e.note}</span></td><td>{e.units?.name}</td><td className="n">{inr(e.amount)}</td><td>{m.role === "owner" && <ActButton className="link text-sm" confirm={`Delete this ${e.category} expense of ${inr(e.amount)}?`} run={deleteExpense.bind(null, e.id)}>Delete</ActButton>}</td></tr>)}</Table><Pager page={page} total={count ?? 0} query={{}} /></Card></div></>;
}
