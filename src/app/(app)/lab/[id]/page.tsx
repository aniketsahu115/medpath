import Link from "next/link";
import { notFound } from "next/navigation";
import { ActButton, ActionForm, ShareButton } from "@/components/client";
import { ResultsForm } from "@/components/detail";
import { Badge, Card, Field, Head, Table } from "@/components/ui";
import { advanceSample, reopenReport, verifyReport } from "@/lib/actions";
import { SAMPLE_STEPS, dateTime, day, inr, isUuid } from "@/lib/format";
import { waReady } from "@/lib/share";
import { db, me, must } from "@/lib/supabase";
export const metadata = { title: "Booking" };
export default async function Page({ params }: PageProps<"/lab/[id]">) {
  const { id } = await params, m = await me(), c = await db(); if (!isUuid(id)) notFound();
  const { data: b } = await c.from("bookings").select("*,customers(id,name,code,phone),invoices(id,number,total,due),results(*),lab_reports(version,verified_at,withdrawn_reason,snapshot->signatory)").eq("id", id).maybeSingle(); if (!b) notFound();
  const msgs = must(await c.from("messages").select("id,status,error,created_at").eq("ref_id", id).order("created_at", { ascending: false }));
  const past = new Map(must(await c.rpc("previous_results", { p_booking: id })).map((r: { id: string; value: string; day: string }) => [r.id, `${r.value} on ${day(r.day)}`]));
  const step = SAMPLE_STEPS.indexOf(b.status), ready = ["verified", "delivered"].includes(b.status), edit = ["collected", "processing", "entered"].includes(b.status);
  const rows = b.results.sort((x: { tseq: number; seq: number }, y: { tseq: number; seq: number }) => x.tseq - y.tseq || x.seq - y.seq);
  return <><Head title={b.number} sub={<><Link className="link" href={`/customers/${b.customers.id}`}>{b.customers.name}</Link>, {b.patient_age} yrs, {b.patient_gender}{b.referred_by && `, referred by ${b.referred_by}`}</>}>{ready && <a className="btn btn-main" target="_blank" href={`/api/pdf/report/${id}`}>Print report</a>}<Link className="btn" href={`/invoices/${b.invoices.id}`}>Bill {b.invoices.number}</Link></Head>
    {b.status === "cancelled" ? <p className="mb-4"><Badge s="cancelled" /></p> : <ol className="mb-4 flex flex-wrap gap-2 text-sm" aria-label="Sample progress">{SAMPLE_STEPS.map((s, i) => <li key={s} aria-current={i === step ? "step" : undefined} className={`rounded-full border px-3 py-1 ${i < step ? "border-emerald-200 bg-emerald-50 text-emerald-900" : i === step ? "border-brand bg-brand font-medium text-white" : "border-line bg-white text-mute"}`}>{s === "entered" ? "Results entered" : s[0].toUpperCase() + s.slice(1)}</li>)}</ol>}
    <div className="grid items-start gap-4 lg:grid-cols-[1fr_20rem]"><Card title="Results">{b.status === "booked" ? <p className="text-sm text-mute">Mark the sample as collected to start entering results.</p> : <ResultsForm key={b.status} id={id} rows={rows.map((r: { id: string }) => ({ ...r, prev: past.get(r.id) }))} locked={!edit} />}</Card>
      <div className="grid gap-4"><Card title="Next step"><div className="grid gap-3 text-sm">{b.sample_no && <p>Sample <b>{b.sample_no}</b><br /><span className="text-mute">Collected {dateTime(b.collected_at)}</span></p>}
        {b.status === "booked" && <><p className="text-mute">Sample needed: {[...new Set(rows.map((r: { test_name: string }) => r.test_name))].join(", ")}</p><ActButton className="btn btn-go" run={advanceSample.bind(null, id, "collected")}>Sample collected</ActButton></>}{b.status === "collected" && <ActButton run={advanceSample.bind(null, id, "processing")}>Start processing</ActButton>}{b.status === "processing" && <p>Enter every result to send this for verification.</p>}
        {b.status === "entered" && (m.can_verify ? <ActButton className="btn btn-go" confirm="Verify and sign this report?" run={verifyReport.bind(null, id)}>Verify and sign report</ActButton> : <p>Waiting for an authorised signatory to verify.</p>)}{ready && <ShareButton kind="report" id={id} api={waReady(m.lab?.wa_phone_id ?? "")} />}{b.status === "verified" && <ActButton run={advanceSample.bind(null, id, "delivered")}>Mark as handed over</ActButton>}{b.invoices.due > 0 && <p className="text-amber-800">{inr(b.invoices.due)} still due</p>}</div></Card>
        {ready && m.can_verify && <details className="card"><summary className="font-semibold">Correct this report</summary><div className="mt-3"><p className="mb-3 text-sm text-mute">Links already sent will stop working until a corrected version is signed.</p><ActionForm action={reopenReport} submit="Reopen for correction" tone="btn-bad"><input type="hidden" name="id" value={id} /><Field label="Reason" name="reason" required /></ActionForm></div></details>}
        {b.lab_reports.length > 0 && <Card title="Report versions"><ul className="grid gap-2 text-sm">{b.lab_reports.map((r: { version: number; verified_at: string; withdrawn_reason: string | null; signatory: { name: string } }) => <li key={r.version}>Version {r.version}, {r.signatory.name}<span className="block text-xs text-mute">{dateTime(r.verified_at)}{r.withdrawn_reason && `. Withdrawn: ${r.withdrawn_reason}`}</span></li>)}</ul></Card>}
        {msgs.length > 0 && <Card title="WhatsApp"><Table count={msgs.length} empty="" head={["Date", "Status"]}>{msgs.map((x) => <tr key={x.id}><td>{dateTime(x.created_at)}</td><td><Badge s={x.status} />{x.error}</td></tr>)}</Table></Card>}</div></div></>;
}
