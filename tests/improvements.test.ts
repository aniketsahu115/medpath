import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { randomUUID as uuid } from "node:crypto";
pg.types.setTypeParser(1700, Number);
const url = process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error("Tests only run against a local database");
const pool = new pg.Pool({ connectionString: url, max: 5 });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
const sql = async (q: string, a: unknown[] = []): Promise<Row[]> => (await pool.query(q, a)).rows;
async function as(user: string, q: string, a: unknown[] = []): Promise<Row[]> {
  const c = await pool.connect();
  try { await c.query("begin"); await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: user })]); await c.query("set local role authenticated"); const r = await c.query(q, a); await c.query("commit"); return r.rows; }
  catch (e) { await c.query("rollback"); throw e; } finally { c.release(); }
}
const org = uuid(), store = uuid(), lab = uuid(), owner = uuid(), clerk = uuid(), tech = uuid(), doc = uuid(); let med = "", sup = "", cust = "";
beforeAll(async () => {
  for (const u of [owner, clerk, tech, doc]) await sql("insert into auth.users(id,email,aud,role) values($1,$2,'authenticated','authenticated')", [u, `${u}@t.local`]);
  await sql("insert into organizations(id,name) values($1,'Imp')", [org]);
  await sql("insert into units(id,org_id,kind,name,gst_mode,invoice_prefix) values($1,$3,'store','S','regular','IS'),($2,$3,'lab','L','unregistered','IL')", [store, lab, org]);
  await sql("insert into members(user_id,org_id,unit_id,role,name,qualification,reg_no,can_verify) values($1,$5,null,'owner','O','','',false),($2,$5,$6,'store','C','','',false),($3,$5,$7,'lab','T','','',false),($4,$5,$7,'pathologist','D','MD','R',true)", [owner, clerk, tech, doc, org, store, lab]);
  med = (await sql("insert into medicines(org_id,unit_id,name,pack_size,gst_rate) values($1,$2,'M',10,5) returning id", [org, store]))[0].id;
  sup = (await sql("insert into suppliers(org_id,unit_id,name) values($1,$2,'S') returning id", [org, store]))[0].id;
  cust = (await sql("insert into customers(org_id,name,phone,age,gender,wa_consent) values($1,'A','9876543210',40,'M',true) returning id", [org]))[0].id;
});
afterAll(() => pool.end());
const today = async () => (await sql("select app.today()::text d"))[0].d as string;
const line = (o: Row = {}) => ({ medicine_id: med, batch_no: "B1", expiry: "2030-01-31", packs: 10, free_packs: 0, rate: 20, mrp: 40, gst_rate: 5, ...o });
const buy = async (no: string, items: Row[], date?: string) => ({ unit_id: store, supplier_id: sup, bill_no: no, bill_date: date ?? await today(), items });
const batch = async (no: string) => (await sql("select * from batches where medicine_id=$1 and batch_no=$2", [med, no]))[0];
const fix = (id: string, p: Row | null, why = "typo") => as(clerk, "select fix_purchase($1,$2,$3)", [id, p, why]);

describe("purchase correction", () => {
  it("corrects quantity and rate after some were sold, and carries the cost into profit", async () => {
    const id = (await as(clerk, "select create_purchase($1) id", [await buy("1", [line()])]))[0].id, b = await batch("B1");
    const inv = (await as(clerk, "select create_sale($1) id", [{ unit_id: store, client_ref: uuid(), items: [{ batch_id: b.id, qty: 30 }], payments: [{ amount: 120, mode: "cash" }] }]))[0].id;
    await as(owner, "select adjust_stock($1,-10,'damage','x')", [b.id]);
    await fix(id, await buy("1A", [line({ packs: 8, rate: 25 })]));
    expect(await batch("B1")).toMatchObject({ qty: 40, unit_cost: 2.5 });
    expect((await sql("select cost from invoice_items where invoice_id=$1", [inv]))[0].cost).toBe(75);
    const p = (await as(owner, "select report('profit',$1,app.today(),app.today()) r", [store]))[0].r[0];
    expect(p).toMatchObject({ "Cost of goods": 75, "Stock written off": 25 });
    expect((await sql("select sum(delta)::int s from stock_moves where batch_id=$1", [b.id]))[0].s).toBe(40);
    await expect(fix(id, await buy("1A", [line({ packs: 3 })]))).rejects.toThrow(/at least 40 units/);
    await expect(fix(id, await buy("1A", [line({ batch_no: "OTHER" })]))).rejects.toThrow(/already been sold/);
    await expect(fix(id, null)).rejects.toThrow(/already been sold/);
    expect(await batch("B1")).toMatchObject({ qty: 40 }); expect(await batch("OTHER")).toBeUndefined();
  });
  it("moves unsold stock to the right batch, cancels, and allows the bill number again", async () => {
    const p = await buy("2", [line({ batch_no: "WRNG" })]), id = (await as(clerk, "select create_purchase($1) id", [p]))[0].id;
    await fix(id, { ...p, items: [line({ batch_no: "RIGHT", free_packs: 1 })] });
    expect((await batch("WRNG")).qty).toBe(0); expect((await batch("RIGHT")).qty).toBe(110);
    await expect(fix(id, null, " ")).rejects.toThrow(/reason/);
    await fix(id, null); expect((await batch("RIGHT")).qty).toBe(0);
    await expect(fix(id, null)).rejects.toThrow(/already cancelled/);
    expect((await as(owner, "select report('purchases',$1,app.today(),app.today()) r", [store]))[0].r.map((x: Row) => x["Bill no"])).not.toContain("2");
    await as(clerk, "select create_purchase($1)", [p]);
    await expect(as(tech, "select fix_purchase($1,null,'x')", [id])).rejects.toThrow(/access/);
  });
  it("two corrections in one session do not mix, and closed months stay closed", async () => {
    const p = await buy("3", [line({ batch_no: "OLD" })], "2026-02-10"), id = (await as(clerk, "select create_purchase($1) id", [p]))[0].id;
    await as(owner, "select close_month($1,'2026-02-01')", [store]);
    await expect(fix(id, null)).rejects.toThrow(/closed/);
  });
});

describe("lab", () => {
  const lipid = (calc: Row) => ({ unit_id: lab, code: "L" + uuid().slice(0, 6), name: "Lipid", category: "Bio", sample_type: "Serum", price: 600, params: [{ name: "TC", ranges: [{ g: "A", lo: 0, hi: 200 }] }, { name: "TG" }, { name: "HDL" }, { name: "LDL", ranges: [{ g: "A", lo: 0, hi: 100 }], calc }] });
  const good = { f: "{TC} - {HDL} - {TG} / 5", when: "{TG} <= 400", dp: 0 };
  const book = async (o: Row) => (await as(tech, "select create_booking($1) id", [{ unit_id: lab, client_ref: uuid(), customer_id: cust, ...o }]))[0].id as string;
  const enter = async (b: string, v: Row) => { const r = await sql("select id,name from results where booking_id=$1", [b]); await as(tech, "select save_results($1,$2)", [b, JSON.stringify(r.filter((x) => x.name in v).map((x) => ({ id: x.id, value: v[x.name] })))]); return Object.fromEntries((await sql("select name,value,flag from results where booking_id=$1", [b])).map((x) => [x.name, x.value + x.flag])); };
  it("refuses unsafe or wrong formulas", async () => {
    for (const f of ["{TC}; drop table tests", "{TC} -- 1", "pg_sleep(5)", "{Nope} + 1", "{TC} +", "{TC} /* x */"]) await expect(as(tech, "select save_test($1)", [lipid({ f })]), f).rejects.toThrow(/formula/i);
    await as(tech, "select save_test($1)", [lipid({ f: "{TC} * (4/5)" })]);
  });
  it("calculates LDL, leaves it for typing when triglycerides are too high, and shows past values", async () => {
    const t = (await as(tech, "select save_test($1) id", [lipid(good)]))[0].id, b1 = await book({ tests: [t] });
    await as(tech, "select advance_sample($1,'collected')", [b1]);
    expect(await enter(b1, { TC: "210", TG: "150", HDL: "45", LDL: "999" })).toMatchObject({ LDL: "135H" });
    expect(await enter(b1, { TG: "450", LDL: "135" })).toMatchObject({ LDL: "" });
    expect((await sql("select status from bookings where id=$1", [b1]))[0].status).toBe("processing");
    expect(await enter(b1, { LDL: "90" })).toMatchObject({ LDL: "90" });
    await as(doc, "select verify_report($1)", [b1]);
    const b2 = await book({ tests: [t] }); await as(tech, "select advance_sample($1,'collected')", [b2]); await enter(b2, { TC: "200", TG: "100", HDL: "50" }); await as(doc, "select verify_report($1)", [b2]);
    const res = (await sql("select snapshot->'results' r from lab_reports where booking_id=$1", [b2]))[0].r;
    expect(res.map((x: Row) => [x.name, x.value, x.prev])).toEqual([["TC", "200", "210"], ["TG", "100", "450"], ["HDL", "50", "45"], ["LDL", "130", "90"]]);
  });
  it("bills a package as one line with results for each test", async () => {
    const t1 = (await as(tech, "select save_test($1) id", [lipid(good)]))[0].id, t2 = (await as(tech, "select save_test($1) id", [{ ...lipid(good), name: "Two", params: [{ name: "V" }] }]))[0].id;
    const k = (await as(tech, "select save_package($1) id", [{ unit_id: lab, name: "Health", price: 799, tests: [t1, t2] }]))[0].id;
    const b = await book({ packages: [k], discount_pct: 10 });
    expect((await sql("select total,(select count(*)::int from invoice_items where invoice_id=i.id) lines,(select count(*)::int from results where booking_id=$1) results from invoices i where id=(select invoice_id from bookings where id=$1)", [b]))[0]).toEqual({ total: 719, lines: 1, results: 5 });
    await expect(book({ packages: [k], tests: [t1] })).rejects.toThrow(/twice/);
    expect(await as(clerk, "select id from packages")).toEqual([]);
    await expect(as(tech, "update packages set price=1")).rejects.toThrow(/permission denied/);
  });
});

describe("reminders", () => {
  it("need their own consent and only list what is outstanding", async () => {
    const b = (await sql("insert into batches(org_id,unit_id,medicine_id,batch_no,expiry,mrp,qty) values($1,$2,$3,'R1','2030-01-01',40,100) returning id", [org, store, med]))[0].id;
    const i = (await as(clerk, "select create_sale($1) id", [{ unit_id: store, client_ref: uuid(), customer_id: cust, items: [{ batch_id: b, qty: 10 }] }]))[0].id;
    const send = (k: string) => as(clerk, "select log_message($1,$2,'manual')", [k, i]);
    await expect(send("due")).rejects.toThrow(/not agreed to reminders/);
    await sql("update customers set wa_reminders=true where id=$1", [cust]);
    await expect(send("refill")).rejects.toThrow(/No refill date/);
    await as(clerk, "select set_refill($1,app.today()+2)", [i]);
    const list = async () => (await as(clerk, "select reminders() r"))[0].r;
    expect(await list()).toMatchObject({ due: [{ id: i, last: null }], refill: [{ id: i }] });
    await send("refill"); await send("due"); const l = await list(); expect(l.refill).toEqual([]); expect(l.due[0].last).not.toBeNull();
    await as(clerk, "select add_payment($1,40,'cash')", [i]); expect((await list()).due).toEqual([]); await expect(send("due")).rejects.toThrow(/Nothing is due/);
  });
});
