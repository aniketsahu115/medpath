import "server-only";
import path from "node:path";
import { Document, Font, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReactNode } from "react";
import { dateTime, day, expiry, num } from "./format";
import { upiQr } from "./upi";
import { must } from "./supabase";

// Built-in PDF fonts have no rupee sign, so amounts say "Rs.". Hindi and Marathi names fall back to Noto Devanagari.
for (const fontWeight of [400, 700] as const)
  Font.register({ family: "Deva", fontWeight, src: path.join(process.cwd(), "public/fonts", `noto-sans-devanagari-devanagari-${fontWeight}-normal.woff`) });
Font.registerHyphenationCallback((w) => [w]);
const FONT = ["Helvetica", "Deva"] as unknown as string, BOLD = ["Helvetica-Bold", "Deva"] as unknown as string;
/* eslint-disable @typescript-eslint/no-explicit-any, jsx-a11y/alt-text */
const LOGO = path.join(process.cwd(), "public/logo.png");
type R = Record<string, any>;
const C = { ink: "#0f172a", mute: "#64748b", line: "#cbd5e1", brand: "#0f5c8c", bad: "#b91c1c" };
const s = StyleSheet.create({
  page: { padding: 32, paddingBottom: 60, fontSize: 9, color: C.ink, fontFamily: FONT },
  h1: { fontSize: 17, fontFamily: BOLD, color: C.brand }, b: { fontFamily: BOLD }, mute: { color: C.mute },
  row: { flexDirection: "row" }, between: { flexDirection: "row", justifyContent: "space-between" },
  head: { borderBottomWidth: 1.5, borderColor: C.brand, paddingBottom: 8, marginBottom: 10 },
  th: { flexDirection: "row", backgroundColor: "#e8f1f7", paddingVertical: 5, fontFamily: BOLD },
  tr: { flexDirection: "row", borderBottomWidth: 0.5, borderColor: C.line, paddingVertical: 5 },
  foot: { position: "absolute", bottom: 24, left: 32, right: 32, borderTopWidth: 0.5, borderColor: C.line, paddingTop: 6, color: C.mute, fontSize: 8, textAlign: "center" },
});
const Cell = ({ w, right, children, style }: { w: number; right?: boolean; children?: ReactNode; style?: any }) =>
  <Text style={[{ width: `${w}%`, paddingHorizontal: 3, textAlign: right ? "right" : "left" }, style]}>{children}</Text>;
const Letterhead = ({ u, title }: { u: R; title: string }) => (
  <View style={[s.head, s.between]} fixed>
    <View style={[s.row, { maxWidth: "70%" }]}><Image src={LOGO} style={{ height: 52, marginRight: 10 }} /><View style={{ flexShrink: 1 }}>
      <Text style={s.h1}>{u.name}</Text>
      <Text style={{ marginTop: 4 }}>{u.address}</Text>
      <Text>{[u.phone && `Phone: ${u.phone}`, u.email].filter(Boolean).join("   ")}</Text>
      <Text>{[u.licence_no && `${u.kind === "store" ? "Drug licence" : "Reg."} no: ${u.licence_no}`, u.gstin && `GSTIN: ${u.gstin}`].filter(Boolean).join("   ")}</Text>
    </View></View>
    <Text style={[s.b, { fontSize: 11 }]}>{title}</Text>
  </View>);
const Pair = ({ k, v }: { k: string; v: ReactNode }) => <Text style={{ marginBottom: 2 }}><Text style={s.mute}>{k}: </Text>{v}</Text>;

export async function invoicePdf(c: SupabaseClient, id: string, size: "a4" | "thermal" = "a4") {
  const inv: R = must(await c.from("invoices").select("*, units(*), invoice_items(*), payments(amount,mode)").eq("id", id).single());
  const u = inv.units, items = (inv.invoice_items as R[]).sort((a, b) => a.seq - b.seq), sale = inv.kind === "sale";
  const title = inv.gst_mode === "regular" && sale ? "TAX INVOICE" : sale ? "BILL OF SUPPLY" : "BILL";
  const modes = [...new Set((inv.payments as R[]).filter((p) => p.amount > 0).map((p) => p.mode.toUpperCase()))].join(", ");
  const totals: [string, number, boolean?][] = [["Gross", inv.gross], ["Discount", -inv.discount],
    ...(inv.gst_mode === "regular" && sale ? [["Taxable value", inv.taxable], ["CGST", inv.cgst], ["SGST", inv.sgst]] as [string, number][] : []),
    ["Round off", inv.round_off], ["Total", inv.total, true], ...(inv.returned > 0 ? [["Returned", -inv.returned]] as [string, number][] : []), ["Paid", inv.paid], ["Balance due", inv.due, true]];
  const qr = inv.status === "final" ? await upiQr(u.upi_id, u.name, inv.due, inv.number) : null;
  const stamp = inv.status === "cancelled" ? <Text style={[s.b, { color: C.bad, fontSize: 12, marginVertical: 6 }]}>CANCELLED: {inv.cancel_reason}</Text> : null;

  const thermal = () => (
    <Page size={[227, 300 + items.length * 34 + totals.length * 12 + (qr ? 110 : 0)]} style={{ padding: 10, fontSize: 8, fontFamily: FONT }}>
      <Image src={LOGO} style={{ height: 34, alignSelf: "center", marginBottom: 3 }} />
      <Text style={[s.b, { fontSize: 11, textAlign: "center" }]}>{u.name}</Text>
      {[u.address, u.phone, u.licence_no && `Lic: ${u.licence_no}`, u.gstin && `GSTIN: ${u.gstin}`].filter(Boolean).map((t: string) => <Text key={t} style={{ textAlign: "center" }}>{t}</Text>)}
      <Text style={[s.b, { textAlign: "center", marginVertical: 4 }]}>{title}</Text>
      <Text>{inv.number}   {dateTime(inv.created_at)}</Text><Text>{inv.customer_name}{inv.doctor_name && `   Doctor: ${inv.doctor_name}`}</Text>{stamp}
      <View style={{ borderTopWidth: 0.5, borderBottomWidth: 0.5, marginVertical: 5, paddingVertical: 3 }}>
        {items.map((x) => <View key={x.id} style={{ marginBottom: 3 }}><Text style={s.b}>{x.description}</Text>
          <View style={s.between}><Text>{sale ? `${x.qty} x ${num(x.mrp / x.pack_size)}  B:${x.batch_no} E:${expiry(x.expiry)}` : ""}{x.discount_pct > 0 && ` -${x.discount_pct}%`}</Text><Text>{num(x.amount)}</Text></View></View>)}
      </View>
      {totals.map(([k, v, b]) => <View key={k} style={[s.between, b ? s.b : {}]}><Text>{k}</Text><Text>{num(v)}</Text></View>)}
      {qr && <View style={{ alignItems: "center", marginTop: 6 }}><Image src={qr} style={{ width: 90 }} /><Text>Scan to pay Rs. {num(inv.due)} by UPI</Text></View>}
      <Text style={{ textAlign: "center", marginTop: 8 }}>{u.footer || "Thank you"}</Text>
    </Page>);

  const a4 = () => (
    <Page size="A4" style={s.page}>
      <Letterhead u={u} title={title} />{stamp}
      <View style={[s.between, { marginBottom: 10 }]}>
        <View><Pair k={sale ? "Customer" : "Patient"} v={inv.customer_name} />{inv.customer_phone && <Pair k="Phone" v={inv.customer_phone} />}{inv.customer_address ? <Pair k="Address" v={inv.customer_address} /> : null}{inv.doctor_name ? <Pair k="Doctor" v={[inv.doctor_name, inv.doctor_address].filter(Boolean).join(", ")} /> : null}</View>
        <View><Pair k="Bill no" v={inv.number} /><Pair k="Date" v={dateTime(inv.created_at)} />{modes && <Pair k="Paid by" v={modes} />}</View>
      </View>
      {sale ? <>
        <View style={s.th}><Cell w={4}>#</Cell><Cell w={25}>Medicine</Cell><Cell w={9}>HSN</Cell><Cell w={12}>Batch</Cell><Cell w={8}>Expiry</Cell><Cell w={10} right>MRP/pack</Cell><Cell w={7} right>Qty</Cell><Cell w={7} right>Disc%</Cell><Cell w={7} right>GST%</Cell><Cell w={11} right>Amount</Cell></View>
        {items.map((x, i) => <View key={x.id} style={s.tr} wrap={false}><Cell w={4}>{i + 1}</Cell><Cell w={25}>{x.description}{x.schedule !== "OTC" && `  [Sch ${x.schedule}]`}{x.manufacturer && `\n${x.manufacturer}`}</Cell><Cell w={9}>{x.hsn}</Cell><Cell w={12}>{x.batch_no}</Cell><Cell w={8}>{expiry(x.expiry)}</Cell><Cell w={10} right>{num(x.mrp)}</Cell><Cell w={7} right>{x.qty}</Cell><Cell w={7} right>{x.discount_pct}</Cell><Cell w={7} right>{x.gst_rate}</Cell><Cell w={11} right>{num(x.amount)}</Cell></View>)}
      </> : <>
        <View style={s.th}><Cell w={6}>#</Cell><Cell w={54}>Test</Cell><Cell w={14} right>Price</Cell><Cell w={12} right>Disc%</Cell><Cell w={14} right>Amount</Cell></View>
        {items.map((x, i) => <View key={x.id} style={s.tr} wrap={false}><Cell w={6}>{i + 1}</Cell><Cell w={54}>{x.description}</Cell><Cell w={14} right>{num(x.mrp)}</Cell><Cell w={12} right>{x.discount_pct}</Cell><Cell w={14} right>{num(x.amount)}</Cell></View>)}
      </>}
      <View style={{ alignSelf: "flex-end", width: 200, marginTop: 12 }} wrap={false}>
        {totals.map(([k, v, b]) => <View key={k} style={[s.between, { paddingVertical: 2 }, b ? [s.b, { borderTopWidth: 0.5, borderColor: C.line, fontSize: 10 }] as any : {}]}><Text>{k}</Text><Text>{b ? "Rs. " : ""}{num(v)}</Text></View>)}
      </View>
      {qr && <View style={{ position: "absolute", left: 32, bottom: 64, alignItems: "center" }}><Image src={qr} style={{ width: 84 }} /><Text>Scan to pay Rs. {num(inv.due)} by UPI</Text></View>}
      {inv.gst_mode === "composition" && <Text style={[s.mute, { marginTop: 8 }]}>Composition taxable person, not eligible to collect tax on supplies.</Text>}
      <View style={[s.between, { marginTop: 40 }]} wrap={false}><Text style={s.mute}>Billed by: {inv.created_by_name}</Text><Text>{sale ? "Pharmacist signature" : "Authorised signature"}</Text></View>
      <Text style={s.foot} fixed>{u.footer || "Computer generated bill"}</Text>
    </Page>);
  return { buffer: await renderToBuffer(<Document title={inv.number}>{size === "thermal" ? thermal() : a4()}</Document>), name: inv.number.replaceAll("/", "-") };
}

/** Renders the frozen snapshot taken when the signatory verified the report, never live data. */
export async function reportPdf(c: SupabaseClient, booking: string) {
  const rep: R = must(await c.from("lab_reports").select("*").eq("booking_id", booking).is("withdrawn_reason", null).order("version", { ascending: false }).limit(1).single());
  const { unit: u, booking: b, patient: p, signatory: g, results } = rep.snapshot as R;
  const past = (results as R[]).some((r) => r.prev), W = past ? [31, 18, 12, 21, 18] : [38, 20, 16, 26, 0];
  const groups = Object.values((results as R[]).reduce<Record<string, R[]>>((a, r) => ((a[r.tseq] ??= []).push(r), a), {}));
  const doc = (
    <Document title={b.number}><Page size="A4" style={s.page}>
      <Letterhead u={u} title="LABORATORY REPORT" />
      <View style={[s.between, { marginBottom: 12 }]}>
        <View><Pair k="Patient" v={p.name} /><Pair k="Age / Sex" v={`${b.patient_age} yrs / ${({ M: "Male", F: "Female", O: "Other" } as R)[b.patient_gender]}`} /><Pair k="Patient ID" v={p.code} />{b.referred_by ? <Pair k="Referred by" v={b.referred_by} /> : null}</View>
        <View><Pair k="Booking" v={b.number} /><Pair k="Sample no" v={b.sample_no} /><Pair k="Collected" v={dateTime(b.collected_at)} /><Pair k="Reported" v={dateTime(rep.verified_at)} />{rep.version > 1 && <Text style={s.b}>Corrected report, version {rep.version}</Text>}</View>
      </View>
      <View style={s.th} fixed><Cell w={W[0]}>Investigation</Cell><Cell w={W[1]}>Result</Cell><Cell w={W[2]}>Unit</Cell><Cell w={W[3]}>Reference range</Cell>{past && <Cell w={W[4]}>Previous</Cell>}</View>
      {groups.map((rows) => <View key={rows[0].tseq} style={{ marginTop: 8 }}>
        <Text style={[s.b, { color: C.brand, fontSize: 10 }]} minPresenceAhead={30}>{rows[0].test_name}<Text style={[s.mute, { fontSize: 8, fontFamily: FONT }]}>   {rows[0].category}{rows[0].method && `, ${rows[0].method}`}</Text></Text>
        {rows.map((r) => <View key={r.id} style={s.tr} wrap={false}><Cell w={W[0]}>{r.name}</Cell><Cell w={W[1]} style={r.flag ? [s.b, { color: C.bad }] : {}}>{r.value}{r.flag && (r.flag === "H" ? "  High" : "  Low")}</Cell><Cell w={W[2]}>{r.uom}</Cell><Cell w={W[3]}>{r.ref_text || (r.lo != null || r.hi != null ? `${r.lo ?? ""} - ${r.hi ?? ""}` : "")}</Cell>{past && <Cell w={W[4]} style={s.mute}>{r.prev ? `${r.prev}  (${day(r.prev_day)})` : ""}</Cell>}</View>)}
      </View>)}
      {b.remarks ? <Text style={{ marginTop: 12 }}><Text style={s.b}>Remarks: </Text>{b.remarks}</Text> : null}
      <View style={{ alignSelf: "flex-end", marginTop: 36, alignItems: "center" }} wrap={false}><Text style={s.mute}>Electronically verified by</Text><Text style={[s.b, { fontSize: 10 }]}>{g.name}</Text><Text>{g.qualification}</Text><Text>Reg. no: {g.reg_no}</Text></View>
      <Text style={s.foot} fixed render={({ pageNumber, totalPages }) => `${u.footer ? u.footer + "   |   " : ""}Page ${pageNumber} of ${totalPages}`} />
    </Page></Document>);
  return { buffer: await renderToBuffer(doc), name: b.number as string };
}

export async function tablePdf(title: string, sub: string, rows: R[]) {
  const cols = Object.keys(rows[0] ?? { "No records": "" }), w = 100 / cols.length;
  const isNum = (k: string) => rows.some((r) => typeof r[k] === "number");
  return renderToBuffer(<Document title={title}><Page size="A4" orientation="landscape" style={[s.page, { fontSize: cols.length > 11 ? 6.5 : 8 }]}>
    <Text style={s.h1}>{title}</Text><Text style={[s.mute, { marginVertical: 6 }]}>{sub}</Text>
    <View style={s.th} fixed>{cols.map((k) => <Cell key={k} w={w} right={isNum(k)}>{k}</Cell>)}</View>
    {rows.map((r, i) => <View key={i} style={s.tr} wrap={false}>{cols.map((k) => <Cell key={k} w={w} right={isNum(k)}>{typeof r[k] === "string" && /^\d{4}-\d\d-\d\d$/.test(r[k]) ? day(r[k]) : r[k] ?? ""}</Cell>)}</View>)}
    <Text style={s.foot} fixed render={({ pageNumber, totalPages }) => `${rows.length} rows   |   Page ${pageNumber} of ${totalPages}`} />
  </Page></Document>);
}
