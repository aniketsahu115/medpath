// First-time setup: creates the organisation, both units and the owner login.
//   npm run setup               production: owner only, details from SETUP_* variables
//   npm run setup -- --sample   adds staff, stock, bills and lab bookings for testing
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomBytes, randomUUID } from "node:crypto";

const env = (k: string, d?: string) => { const v = process.env[k] || d; if (!v) throw new Error(`Set ${k} first (see .env.example)`); return v; };
const URL_ = env("NEXT_PUBLIC_SUPABASE_URL"), PUB = env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"), SECRET = env("SUPABASE_SECRET_KEY");
const sample = process.argv.includes("--sample");
const local = /127\.0\.0\.1|localhost/.test(URL_);
const admin = createClient(URL_, SECRET, { auth: { persistSession: false } });
function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> { if (r.error) throw new Error(r.error.message); return r.data as NonNullable<T>; }

if (sample && !local) throw new Error("Sample data is only for a local database, so real records are never mixed with test ones");
if (ok(await admin.from("organizations").select("id")).length && !process.argv.includes("--another")) throw new Error("Setup was already run on this database. Use `npm run db:reset` locally to start again.");

const password = process.env.SETUP_PASSWORD || (sample ? "Demo-" : "") + randomBytes(9).toString("base64url");
const org = ok(await admin.from("organizations").insert({ name: env("SETUP_ORG", sample ? "Demo Healthcare" : undefined) }).select().single());
const [store, lab] = ok(await admin.from("units").insert([
  { org_id: org.id, kind: "store", name: env("SETUP_STORE_NAME", sample ? "Dev Medical" : undefined), invoice_prefix: "MED", gst_mode: sample ? "regular" : "unregistered", ...(sample && { address: "12 Station Road, Sample Nagar", phone: "9000000001", gstin: "SAMPLE-GSTIN", licence_no: "SAMPLE-DL-20B/21B", footer: "Medicines once sold are returned only with this bill." }) },
  { org_id: org.id, kind: "lab", name: env("SETUP_LAB_NAME", sample ? "Dev Pathology Lab" : undefined), invoice_prefix: "LAB", gst_mode: "unregistered", ...(sample && { address: "4 Hospital Lane, Sample Nagar", phone: "9000000002", licence_no: "SAMPLE-LAB-REG", footer: "Please correlate clinically." }) },
], { defaultToNull: false }).select());

async function person(email: string, name: string, role: string, unit: string | null, extra = {}) {
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  ok(await admin.from("members").insert({ user_id: data.user.id, org_id: org.id, unit_id: unit, role, name, email, ...extra }).select());
}
async function login(email: string): Promise<SupabaseClient> {
  const c = createClient(URL_, PUB, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return c;
}

const ownerEmail = env("SETUP_EMAIL", sample ? "owner@demo.test" : undefined);
await person(ownerEmail, env("SETUP_OWNER_NAME", sample ? "Demo Owner" : undefined), "owner", null);

if (sample) {
  await person("store@demo.test", "Demo Pharmacist", "store", store.id);
  await person("lab@demo.test", "Demo Technician", "lab", lab.id);
  await person("doctor@demo.test", "Dr Demo Pathologist", "pathologist", lab.id, { qualification: "MD Pathology", reg_no: "SAMPLE-REG-001", can_verify: true });
  const [o, s, l, d] = await Promise.all([ownerEmail, "store@demo.test", "lab@demo.test", "doctor@demo.test"].map(login));
  const O = { org_id: org.id }, day = 864e5, iso = (n: number) => new Date(Date.now() + n * day).toISOString();

  const people: [string, string, number, string][] = [["Asha Verma", "9876500001", 34, "F"], ["Ravi Kumar", "9876500002", 52, "M"], ["Meena Joshi", "9876500003", 61, "F"], ["Imran Khan", "9876500004", 28, "M"], ["Sunita Rao", "9876500005", 45, "F"], ["Kabir Singh", "9876500006", 9, "M"]];
  const cust = ok(await s.from("customers").insert(people.map(([name, phone, age, gender]) => ({ ...O, name, phone, age, gender, address: "Sample Nagar", wa_consent: true }))).select());

  const meds: [string, string, string, number, number, string, number, number][] = [ // name, generic, pack, size, gst, schedule, mrp, rate
    ["Dolo 650 Tablet", "Paracetamol 650mg", "strip", 15, 5, "OTC", 34, 24], ["Crocin Advance", "Paracetamol 500mg", "strip", 20, 5, "OTC", 25, 18],
    ["Azithral 500", "Azithromycin 500mg", "strip", 5, 5, "H", 132, 94], ["Pan 40", "Pantoprazole 40mg", "strip", 15, 5, "H", 170, 121],
    ["Cetzine 10", "Cetirizine 10mg", "strip", 10, 5, "OTC", 21, 14], ["Glycomet 500", "Metformin 500mg", "strip", 20, 5, "H", 48, 33],
    ["Cefixime 200", "Cefixime 200mg", "strip", 10, 5, "H1", 110, 72], ["ORS Orange", "Oral rehydration salts", "sachet", 1, 5, "OTC", 22, 15],
    ["Benadryl Syrup 150ml", "Diphenhydramine", "bottle", 1, 5, "OTC", 145, 108], ["Telma 40", "Telmisartan 40mg", "strip", 15, 5, "H", 215, 155]];
  const m = ok(await s.from("medicines").insert(meds.map(([name, generic, pack_label, pack_size, gst_rate, schedule], i) => ({ ...O, unit_id: store.id, name, generic, manufacturer: "Sample Pharma", pack_label, pack_size, gst_rate, schedule, reorder_level: pack_size * 5, rack: `R${1 + (i % 4)}` }))).select());
  const sup = ok(await s.from("suppliers").insert({ ...O, unit_id: store.id, name: "Sample Distributors", phone: "9000000003", licence_no: "SAMPLE-DL" }).select().single());
  ok(await s.rpc("create_purchase", { p: { unit_id: store.id, supplier_id: sup.id, bill_no: "SD-1001", bill_date: iso(-2).slice(0, 10),
    items: m.map((x, i) => ({ medicine_id: x.id, batch_no: `BT${100 + i}`, expiry: iso(i === 4 ? 25 : i === 7 ? 70 : 500 + i * 30).slice(0, 10), packs: i === 9 ? 4 : 40, free_packs: i % 3 === 0 && i < 9 ? 2 : 0, rate: meds[i][7], mrp: meds[i][6], gst_rate: meds[i][4] })) } }));

  const b = ok(await s.from("batches").select("id,medicine_id"));
  const batch = (i: number) => b.find((x) => x.medicine_id === m[i].id)!.id;
  for (let k = 0; k < 24; k++) {
    const items = [{ batch_id: batch(k % 9), qty: meds[k % 9][3] * (1 + (k % 2)), discount_pct: k % 4 ? 0 : 5 }, ...((k + 4) % 9 !== k % 9 && k % 3 ? [{ batch_id: batch((k + 4) % 9), qty: meds[(k + 4) % 9][3], discount_pct: 0 }] : [])];
    const id = ok(await s.rpc("create_sale", { p: { unit_id: store.id, client_ref: randomUUID(), customer_id: cust[k % 6].id, doctor_name: "Dr S Mehta", doctor_address: "Sample Clinic, MG Road", items } })) as string;
    const inv = ok(await s.from("invoices").select("total").eq("id", id).single());
    if (k % 7) ok({ data: 1, error: (await s.rpc("add_payment", { p_invoice: id, p_amount: inv.total, p_mode: ["cash", "upi", "card"][k % 3], p_reference: "" })).error });
    // spread sample bills over the last two weeks so charts and date filters have something to show
    const at = iso(-Math.floor((23 - k) / 1.8));
    for (const [t, c] of [["invoices", "id"], ["payments", "invoice_id"], ["stock_moves", "ref_id"]]) ok({ data: 1, error: (await admin.from(t).update({ created_at: at }).eq(c, id)).error });
  }

  const R = (g: string, lo: number, hi: number, amin = 0, amax = 130) => ({ g, lo, hi, amin, amax });
  const catalogue = [
    { code: "CBC", name: "Complete Blood Count", category: "Haematology", sample_type: "Whole blood (EDTA)", method: "Automated cell counter", price: 350, params: [
      { name: "Haemoglobin", uom: "g/dL", ranges: [R("A", 11.5, 15.5, 0, 12), R("M", 13, 17), R("F", 12, 15)] }, { name: "Total WBC count", uom: "/µL", ranges: [R("A", 4000, 11000)] },
      { name: "Platelet count", uom: "/µL", ranges: [R("A", 150000, 410000)] }, { name: "PCV", uom: "%", ranges: [R("M", 40, 50), R("F", 36, 46)] }] },
    { code: "FBS", name: "Fasting Blood Sugar", category: "Biochemistry", sample_type: "Fluoride plasma", method: "GOD-POD", price: 80, params: [{ name: "Glucose, fasting", uom: "mg/dL", ranges: [R("A", 70, 100)] }] },
    { code: "LIPID", name: "Lipid Profile", category: "Biochemistry", sample_type: "Serum", method: "Enzymatic", price: 600, params: [
      { name: "Total cholesterol", uom: "mg/dL", ranges: [R("A", 0, 200)] }, { name: "Triglycerides", uom: "mg/dL", ranges: [R("A", 0, 150)] }, { name: "HDL cholesterol", uom: "mg/dL", ranges: [R("M", 40, 100), R("F", 50, 100)] },
      { name: "LDL cholesterol", uom: "mg/dL", ranges: [R("A", 0, 100)], calc: { f: "{Total cholesterol} - {HDL cholesterol} - {Triglycerides} / 5", when: "{Triglycerides} <= 400", dp: 0 } }] },
    { code: "URINE", name: "Urine Routine", category: "Clinical Pathology", sample_type: "Urine", method: "Dipstick and microscopy", price: 120, params: [{ name: "Colour", ranges: [{ g: "A", text: "Pale yellow" }] }, { name: "Protein", ranges: [{ g: "A", text: "Absent" }] }, { name: "Sugar", ranges: [{ g: "A", text: "Absent" }] }] },
    { code: "TSH", name: "Thyroid Stimulating Hormone", category: "Immunology", sample_type: "Serum", method: "CLIA", price: 300, params: [{ name: "TSH", uom: "µIU/mL", ranges: [R("A", 0.4, 4.2)] }] }];
  const tests: string[] = [];
  for (const t of catalogue) tests.push(ok(await l.rpc("save_test", { p: { unit_id: lab.id, ...t } })) as string);
  ok(await l.rpc("save_package", { p: { unit_id: lab.id, name: "Basic Health Check", price: 899, tests: [tests[0], tests[1], tests[2]] } }));
  const sampleValue: Record<string, string> = { Haemoglobin: "10.8", "Total WBC count": "7800", "Platelet count": "245000", PCV: "38", "Glucose, fasting": "128", "Total cholesterol": "212", Triglycerides: "140", "HDL cholesterol": "46", Colour: "Pale yellow", Protein: "Absent", Sugar: "Absent", TSH: "2.1" };
  for (let k = 0; k < 9; k++) {
    const id = ok(await l.rpc("create_booking", { p: { unit_id: lab.id, client_ref: randomUUID(), customer_id: cust[k % 6].id, doctor_name: "Dr S Mehta", tests: [tests[k % 5], ...(k % 2 ? [tests[(k + 1) % 5]] : [])], payments: k % 3 ? [{ amount: 80, mode: "upi" }] : [] } })) as string;
    const adv = async (st: string) => ok({ data: 1, error: (await l.rpc("advance_sample", { p_booking: id, p_status: st })).error });
    if (k < 8) await adv("collected");
    if (k < 6) {
      const rows = ok(await l.from("results").select("id,name").eq("booking_id", id));
      ok({ data: 1, error: (await l.rpc("save_results", { p_booking: id, p_values: rows.map((r) => ({ id: r.id, value: sampleValue[r.name] })) })).error });
    }
    if (k < 4) ok(await d.rpc("verify_report", { p_booking: id }));
    const bk = ok(await l.from("bookings").select("invoice_id").eq("id", id).single()), at = iso(-Math.floor((8 - k) * 1.4));
    const moves: [string, string, string][] = [["bookings", "id", id], ["invoices", "id", bk.invoice_id], ["payments", "invoice_id", bk.invoice_id]];
    for (const [t, c, v] of moves) ok({ data: 1, error: (await admin.from(t).update({ created_at: at }).eq(c, v)).error });
  }
  ok(await o.from("expenses").insert([{ ...O, unit_id: store.id, category: "Electricity", amount: 1850, spent_on: iso(-1).slice(0, 10) }, { ...O, unit_id: lab.id, category: "Reagents", amount: 2400, spent_on: iso(-1).slice(0, 10) }]).select());
  console.log("Sample logins (same password): store@demo.test, lab@demo.test, doctor@demo.test");
}
console.log(`Owner login: ${ownerEmail}\nPassword:    ${password}\nSave this now: it is not stored anywhere.`);
