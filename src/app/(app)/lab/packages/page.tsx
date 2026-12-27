import { ActionForm } from "@/components/client";
import { Badge, Card, Denied, Field, Head } from "@/components/ui";
import { savePackage } from "@/lib/actions";
import { inr } from "@/lib/format";
import { db, me, must } from "@/lib/supabase";
export const metadata = { title: "Test packages" };
type T = { id: string; name: string; price: number }; type K = { id: string; name: string; price: number; test_ids: string[]; active: boolean };
const Form = ({ tests, k }: { tests: T[]; k?: K }) => <ActionForm action={savePackage} submit="Save package" reset={!k}><input type="hidden" name="id" value={k?.id ?? ""} /><div className="grid gap-3 sm:grid-cols-2"><Field label="Package name" name="name" value={k?.name} required /><Field label="Package price (₹)" name="price" type="number" min={0} step="0.01" value={k?.price} required /></div>
  <fieldset><legend className="label">Tests included</legend><div className="grid max-h-64 gap-1 overflow-auto sm:grid-cols-2">{tests.map((t) => <label key={t.id} className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" name="tests" value={t.id} defaultChecked={k?.test_ids.includes(t.id)} className="size-4" />{t.name} <span className="text-mute">{inr(t.price)}</span></label>)}</div></fieldset>{k && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="inactive" className="size-4" defaultChecked={!k.active} />Stop offering this package</label>}</ActionForm>;
export default async function Page() {
  if (!(await me()).lab) return <Denied />; const c = await db(), tests: T[] = must(await c.from("tests").select("id,name,price").eq("active", true).order("name")), list: K[] = must(await c.from("packages").select("*").order("name"));
  return <><Head title="Test packages" sub="Several tests sold together at one price" /><div className="grid items-start gap-4 lg:grid-cols-2"><Card title="Add package"><Form tests={tests} /></Card><div className="grid gap-2">{list.map((k) => { const full = tests.filter((t) => k.test_ids.includes(t.id)).reduce((a, t) => a + t.price, 0); return <details key={k.id} className="card"><summary><b>{k.name}</b> {inr(k.price)} {full > k.price && <span className="text-sm text-mute">instead of {inr(full)}</span>} {!k.active && <Badge s="Stopped" />}</summary><div className="mt-3"><Form tests={tests} k={k} /></div></details>; })}{!list.length && <p className="card text-sm text-mute">No packages yet.</p>}</div></div></>;
}
