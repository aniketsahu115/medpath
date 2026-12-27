// Runs against the local Supabase database. Each run uses its own throwaway organisation.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { randomUUID as uuid } from "node:crypto";

pg.types.setTypeParser(1700, Number);
const url = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error("Tests only run against a local database");
const pool = new pg.Pool({ connectionString: url, max: 10 });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
const sql = async (q: string, a: unknown[] = []): Promise<Row[]> => (await pool.query(q, a)).rows;

/** Run a query exactly as a signed-in user would through the API: RLS and grants apply. */
async function as(user: string, q: string, a: unknown[] = []): Promise<Row[]> {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user, role: "authenticated" })]);
    await c.query("set local role authenticated");
    const r = await c.query(q, a);
    await c.query("commit");
    return r.rows;
  } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
}

const id = { org: uuid(), org2: uuid(), store: uuid(), lab: uuid(), store2: uuid(), owner: uuid(), clerk: uuid(), tech: uuid(), doc: uuid(), alien: uuid(), cust: "", sup: "", med: "", h1: "", test: "" };
const mkBatch = async (med: string, qty: number, mrp: number, exp = "2030-01-31") =>
  (await sql("insert into batches(org_id,unit_id,medicine_id,batch_no,expiry,mrp,unit_cost,qty) values($1,$2,$3,$4,$5,$6,1.5,$7) returning id", [id.org, id.store, med, uuid().slice(0, 8), exp, mrp, qty]))[0].id as string;
const sale = async (o: Row, user = id.clerk) =>
  (await as(user, "select create_sale($1) id", [{ unit_id: id.store, client_ref: uuid(), ...o }]))[0].id as string;
const inv = async (i: string) => (await sql("select * from invoices where id=$1", [i]))[0];
const qty = async (b: string) => (await sql("select qty from batches where id=$1", [b]))[0].qty;

beforeAll(async () => {
  for (const u of [id.owner, id.clerk, id.tech, id.doc, id.alien])
    await sql("insert into auth.users(id,email,aud,role) values($1,$2,'authenticated','authenticated')", [u, `${u}@test.local`]);
  await sql("insert into organizations(id,name) values($1,'Test org'),($2,'Other org')", [id.org, id.org2]);
  await sql(`insert into units(id,org_id,kind,name,gst_mode,invoice_prefix) values($1,$4,'store','S','regular','TS'),($2,$4,'lab','L','unregistered','TL'),($3,$5,'store','X','regular','TX')`, [id.store, id.lab, id.store2, id.org, id.org2]);
  await sql(`insert into members(user_id,org_id,unit_id,role,name,qualification,reg_no,can_verify) values
    ($1,$6,null,'owner','Owner','','',false),($2,$6,$7,'store','Clerk','','',false),($3,$6,$8,'lab','Tech','','',false),
    ($4,$6,$8,'pathologist','Dr P','MD Pathology','REG1',true),($5,$9,null,'owner','Alien','','',false)`,
    [id.owner, id.clerk, id.tech, id.doc, id.alien, id.org, id.store, id.lab, id.org2]);
  id.cust = (await as(id.clerk, "insert into customers(org_id,name,phone,age,gender,wa_consent) values($1,'Asha','9876543210',30,'F',true) returning id", [id.org]))[0].id;
  id.sup = (await as(id.clerk, "insert into suppliers(org_id,unit_id,name) values($1,$2,'Sup') returning id", [id.org, id.store]))[0].id;
  const med = "insert into medicines(org_id,unit_id,name,pack_size,gst_rate,schedule) values($1,$2,$3,10,$4,$5) returning id";
  id.med = (await as(id.clerk, med, [id.org, id.store, "Para", 5, "OTC"]))[0].id;
  id.h1 = (await as(id.clerk, med, [id.org, id.store, "Azi", 5, "H1"]))[0].id;
  id.test = (await as(id.tech, "select save_test($1) id", [{ unit_id: id.lab, code: "HB", name: "Haemoglobin", category: "Haematology", sample_type: "Blood", price: 150,
    params: [{ name: "Hb", uom: "g/dL", ranges: [{ g: "M", lo: 13, hi: 17 }, { g: "F", amin: 0, amax: 12, lo: 11, hi: 14 }, { g: "F", amin: 13, lo: 12, hi: 15 }] }] }]))[0].id;
});
afterAll(() => pool.end());

describe("billing", () => {
  it("splits MRP-inclusive GST and rounds to the rupee", async () => {
    const b = await mkBatch(id.med, 100, 33.35);
    const i = await inv(await sale({ items: [{ batch_id: b, qty: 7, discount_pct: 10 }], payments: [{ amount: 21, mode: "upi" }] }));
    // 33.35*7/10 = 23.35; less 10% = 21.02 (rounded); taxable 20.02; GST 1.00
    expect(i).toMatchObject({ gross: 23.35, discount: 2.33, taxable: 20.02, cgst: 0.5, sgst: 0.5, round_off: -0.02, total: 21, paid: 21, due: 0 });
    expect(i.taxable + i.cgst + i.sgst + i.round_off).toBeCloseTo(i.total, 2);
    expect(await qty(b)).toBe(93);
  });
  it("keeps every bill internally consistent across many prices", async () => {
    const b = await mkBatch(id.med, 100000, 17.77);
    await Promise.all(Array.from({ length: 40 }, (_, k) => sale({ items: [{ batch_id: b, qty: k + 1, discount_pct: (k * 1.37) % 60 }], customer_id: id.cust })));
    const bad = await sql("select number from invoices i where org_id=$1 and (taxable+cgst+sgst+round_off<>total or gross-discount<>taxable+cgst+sgst or abs(round_off)>0.5 or taxable<>(select sum(taxable) from invoice_items where invoice_id=i.id))", [id.org]);
    expect(bad).toEqual([]);
  });
  it("sells the last strip only once when two counters bill together", async () => {
    const b = await mkBatch(id.med, 10, 50);
    const r = await Promise.allSettled(Array.from({ length: 5 }, () => sale({ items: [{ batch_id: b, qty: 10 }], customer_id: id.cust })));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await qty(b)).toBe(0);
  });
  it("creates one bill for a double tap", async () => {
    const b = await mkBatch(id.med, 10, 50), ref = uuid();
    const ids = await Promise.all([1, 2, 3].map(() => sale({ client_ref: ref, items: [{ batch_id: b, qty: 1 }], customer_id: id.cust })));
    expect(new Set(ids).size).toBe(1);
    expect(await qty(b)).toBe(9);
  });
  it("gives invoice numbers without gaps or duplicates, within the 16 character GST limit", async () => {
    const n = (await sql("select number from invoices where unit_id=$1 order by number", [id.store])).map((x) => x.number as string);
    expect(n.map((x) => +x.split("/")[2])).toEqual(n.map((_, i) => i + 1));
    expect(Math.max(...n.map((x) => x.length))).toBeLessThanOrEqual(16);
  });
  it("blocks expired stock, overselling, overpayment and walk-in credit", async () => {
    const b = await mkBatch(id.med, 10, 50), old = await mkBatch(id.med, 10, 50, "2020-01-31");
    await expect(sale({ items: [{ batch_id: old, qty: 1 }] })).rejects.toThrow(/expired/);
    await expect(sale({ items: [{ batch_id: b, qty: 11 }], customer_id: id.cust })).rejects.toThrow(/Only 10 left/);
    await expect(sale({ items: [{ batch_id: b, qty: 10 }], payments: [{ amount: 51, mode: "cash" }] })).rejects.toThrow(/more than the amount due/);
    await expect(sale({ items: [{ batch_id: b, qty: 10 }] })).rejects.toThrow(/saved customer/);
    expect(await qty(b)).toBe(10);
  });
  it("requires prescriber details for Schedule H1 and lists them in the register", async () => {
    const b = await mkBatch(id.h1, 10, 100);
    const base = { items: [{ batch_id: b, qty: 3 }], customer_id: id.cust };
    await expect(sale(base)).rejects.toThrow(/doctor names are required/);
    await expect(sale({ ...base, doctor_name: "Dr R" })).rejects.toThrow(/address is required/);
    await sale({ ...base, doctor_name: "Dr R", doctor_address: "MG Road" });
    const r = (await as(id.clerk, "select report('h1',$1,current_date-2,current_date+1) r", [id.store]))[0].r;
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ Prescriber: "Dr R", "Prescriber address": "MG Road", Quantity: 3 });
  });
  it("handles partial then full returns, reducing dues before refunding", async () => {
    const b = await mkBatch(id.med, 30, 33.33);
    const i = await sale({ items: [{ batch_id: b, qty: 30 }], customer_id: id.cust, payments: [{ amount: 60, mode: "cash" }] }); // total 100, due 40
    const it0 = (await sql("select id from invoice_items where invoice_id=$1", [i]))[0].id;
    const ret = (q: number) => as(id.clerk, "select return_sale($1,$2,'cash',true,'Not needed')", [i, JSON.stringify([{ item_id: it0, qty: q }])]);
    await ret(10);
    expect(await inv(i)).toMatchObject({ returned: 33.33, paid: 60, due: 6.67 });
    await ret(20);
    expect(await inv(i)).toMatchObject({ returned: 100, paid: 0, due: 0 });
    expect(await qty(b)).toBe(30);
    await expect(ret(1)).rejects.toThrow(/more than what was sold/);
  });
  it("lets only the owner cancel, and restores stock and money", async () => {
    const b = await mkBatch(id.med, 10, 50);
    const i = await sale({ items: [{ batch_id: b, qty: 10 }], payments: [{ amount: 50, mode: "upi" }] });
    await expect(as(id.clerk, "select cancel_invoice($1,'x','cash')", [i])).rejects.toThrow(/Only the owner/);
    await as(id.owner, "select cancel_invoice($1,'wrong','upi')", [i]);
    expect(await qty(b)).toBe(10);
    expect((await sql("select sum(amount) s from payments where invoice_id=$1", [i]))[0].s).toBe(0);
  });
});

describe("stock", () => {
  it("receives purchases with free packs and averages cost; duplicates are refused", async () => {
    const p = { unit_id: id.store, supplier_id: id.sup, bill_no: "B-1", bill_date: "2026-04-01", items: [{ medicine_id: id.med, batch_no: "z9", expiry: "2030-06-30", packs: 9, free_packs: 1, rate: 20, mrp: 30, gst_rate: 5 }] };
    await as(id.clerk, "select create_purchase($1)", [p]);
    const b = (await sql("select * from batches where medicine_id=$1 and batch_no='Z9'", [id.med]))[0];
    expect(b).toMatchObject({ qty: 100, unit_cost: 1.8 });
    await expect(as(id.clerk, "select create_purchase($1)", [p])).rejects.toThrow(/duplicate key/);
  });
  it("never goes below zero and records each adjustment", async () => {
    const b = await mkBatch(id.med, 5, 10);
    await expect(as(id.clerk, "select adjust_stock($1,-6,'damage','broken')", [b])).rejects.toThrow(/Only 5/);
    await as(id.clerk, "select adjust_stock($1,-2,'damage','broken')", [b]);
    expect(await qty(b)).toBe(3);
  });
});

describe("pathology", () => {
  it("runs booking to corrected report with signatory rules", async () => {
    const b = (await as(id.tech, "select create_booking($1) id", [{ unit_id: id.lab, client_ref: uuid(), customer_id: id.cust, doctor_name: "Dr R", tests: [id.test], payments: [{ amount: 150, mode: "cash" }] }]))[0].id;
    const res = (await sql("select * from results where booking_id=$1", [b]))[0];
    expect(res).toMatchObject({ lo: 12, hi: 15 }); // adult female range
    const save = (v: string) => as(id.tech, "select save_results($1,$2)", [b, JSON.stringify([{ id: res.id, value: v }])]);
    await expect(save("9")).rejects.toThrow(/cannot be edited/);
    await as(id.tech, "select advance_sample($1,'collected')", [b]);
    await save("9.5");
    expect((await sql("select flag from results where id=$1", [res.id]))[0].flag).toBe("L");
    const share = () => as(id.tech, "select log_message('report',$1,'manual')", [b]);
    await expect(share()).rejects.toThrow(/verified report/);
    await expect(as(id.tech, "select verify_report($1)", [b])).rejects.toThrow(/authorised signatory/);
    await expect(as(id.owner, "select verify_report($1)", [b])).rejects.toThrow(/authorised signatory/);
    await as(id.doc, "select verify_report($1)", [b]);
    await expect(save("10")).rejects.toThrow(/cannot be edited/);
    await share();
    await as(id.doc, "select reopen_report($1,'typo')", [b]);
    await save("12.5");
    await as(id.doc, "select verify_report($1)", [b]);
    const v = await sql("select version, withdrawn_reason, snapshot->'results'->0->>'value' v from lab_reports where booking_id=$1 order by version", [b]);
    expect(v).toEqual([{ version: 1, withdrawn_reason: "typo", v: "9.5" }, { version: 2, withdrawn_reason: null, v: "12.5" }]);
  });
});

describe("access", () => {
  it("keeps units and organisations apart", async () => {
    expect(await as(id.clerk, "select id from bookings")).toEqual([]);
    expect(await as(id.clerk, "select id from results")).toEqual([]);
    expect(await as(id.tech, "select id from batches")).toEqual([]);
    expect(await as(id.alien, "select id from customers")).toEqual([]);
    expect(await as(id.alien, "select id from invoices")).toEqual([]);
    expect(await as(id.clerk, "select id from audit_logs")).toEqual([]);
    expect((await as(id.owner, "select id from audit_logs limit 5")).length).toBe(5);
    await expect(sale({ items: [] }, id.tech)).rejects.toThrow(/access/);
    await expect(sale({ items: [] }, id.alien)).rejects.toThrow(/access/);
  });
  it("refuses direct writes to money, stock, results and roles", async () => {
    for (const q of ["update invoices set total=0", "update batches set qty=999", "delete from payments", "update results set value='1'", "update members set role='owner'",
      "insert into payments(org_id,unit_id,invoice_id,amount,mode) select org_id,unit_id,id,1,'cash' from invoices limit 1", "select * from share_links", "delete from audit_logs", "update medicines set org_id=gen_random_uuid()"])
      await expect(as(id.clerk, q), q).rejects.toThrow(/permission denied|row-level security/);
    await expect(as(id.owner, "select backup_org($1)", [id.org2])).rejects.toThrow(/permission denied/);
    expect(await as(id.clerk, "update units set name='hacked' returning id")).toEqual([]);
  });
  it("gives nothing to anonymous visitors or deactivated staff", async () => {
    const c = await pool.connect();
    await c.query("begin"); await c.query("set local role anon");
    await expect(c.query("select * from public.customers")).rejects.toThrow(/permission denied/);
    await c.query("rollback"); await c.query("begin"); await c.query("set local role anon");
    await expect(c.query("select public.dashboard()")).rejects.toThrow(/permission denied/);
    await c.query("rollback"); c.release();
    await sql("update members set active=false where user_id=$1", [id.alien]);
    expect(await as(id.alien, "select id from units")).toEqual([]);
  });
});

describe("reports", () => {
  const rep = async (k: string, user = id.owner) => (await as(user, "select report($1,$2,current_date-2,current_date+1) r", [k, id.store]))[0].r as Row[];
  const sum = (r: Row[], k: string) => +r.reduce((a, x) => a + x[k], 0).toFixed(2);
  it("agree with each other and with the raw records", async () => {
    const [sales, daily, profit, gst] = await Promise.all(["sales", "daily", "profit", "gst"].map((k) => rep(k)));
    const live = sales.filter((x) => x.Status === "final");
    const net = +(sum(live, "Total") - sum(live, "Returned")).toFixed(2);
    expect(sum(daily, "Net sales")).toBe(net);
    expect(profit[0]["Net sales"]).toBe(net);
    const paid = (await sql("select sum(amount) s from payments where unit_id=$1", [id.store]))[0].s;
    expect(+(sum(daily, "Cash") + sum(daily, "UPI") + sum(daily, "Card")).toFixed(2)).toBe(paid);
    expect(sum(live, "Paid")).toBe(paid);
    expect(Math.abs(sum(gst, "GST") - profit[0]["Less GST"])).toBeLessThan(0.05);
  });
  it("every report runs, and profit is for the owner only", async () => {
    for (const k of ["sales", "pathology", "daily", "customers", "stock", "low_stock", "expiry", "gst", "h1", "dues", "purchases", "expenses", "profit"]) expect(Array.isArray(await rep(k)), k).toBe(true);
    await expect(rep("profit", id.clerk)).rejects.toThrow(/Only the owner/);
    expect((await as(id.clerk, "select dashboard() d"))[0].d.units).toHaveLength(1);
  });
  it("closing a month locks expenses and back-dated purchases", async () => {
    const ex = "insert into expenses(org_id,unit_id,category,amount,spent_on) values($1,$2,'Rent',100,'2026-03-10')";
    await as(id.clerk, ex, [id.org, id.store]);
    await expect(as(id.owner, "select close_month($1,current_date)", [id.store])).rejects.toThrow(/after it ends/);
    await as(id.owner, "select close_month($1,'2026-03-01')", [id.store]);
    await expect(as(id.clerk, ex, [id.org, id.store])).rejects.toThrow(/closed/);
    await expect(as(id.owner, "select close_month($1,'2026-03-01')", [id.store])).rejects.toThrow(/already closed/);
  });
  it("backs up every business table for the owner only", async () => {
    const d = (await as(id.owner, "select backup_data() d"))[0].d;
    expect(d.invoices.length).toBe((await sql("select count(*)::int n from invoices where org_id=$1", [id.org]))[0].n);
    await expect(as(id.clerk, "select backup_data()")).rejects.toThrow(/Only the owner/);
  });
});
