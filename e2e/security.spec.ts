import { createHmac, randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import { expect, test } from "@playwright/test";
import { one, pool, signIn } from "./helpers";

test("signed-out visitors reach nothing", async ({ request }) => {
  for (const p of ["/", "/customers", "/api/export?kind=sales&from=2026-01-01&to=2026-12-31", "/api/backup", "/api/search?t=customers&q=asha", `/api/pdf/invoice/${randomUUID()}`]) { const r = await request.get(p, { maxRedirects: 0 }); expect(r.status(), p).toBe(307); expect(r.headers().location).toContain("/login"); }
  expect((await request.get("/s/not-a-real-token")).status()).toBe(410);
  expect((await request.get("/api/cron/backup")).status()).toBe(401);
  expect((await request.post("/api/whatsapp/webhook", { data: "{}" })).status()).toBe(403);
});
test("store staff cannot open lab, profit, backup or audit", async ({ page }) => {
  await signIn(page, "store");
  for (const p of ["/lab", "/audit", "/lab/tests"]) { await page.goto(p); await expect(page.getByText("not part of your role")).toBeVisible(); }
  const b = await one("select b.id, b.invoice_id from bookings b join lab_reports r on r.booking_id=b.id where r.withdrawn_reason is null limit 1");
  expect((await page.request.get(`/api/pdf/report/${b.id}`)).status()).toBe(404); expect((await page.request.get(`/api/pdf/invoice/${b.invoice_id}`)).status()).toBe(404);
  await page.goto(`/lab/${b.id}`); await expect(page.getByRole("heading", { name: "Record not found" })).toBeVisible(); expect(await page.content()).not.toContain("Haemoglobin");
  expect((await page.request.get("/api/backup")).status()).toBe(403); expect((await page.request.get("/api/export?kind=profit&from=2026-01-01&to=2026-12-31")).status()).toBe(404);
});
test("Excel totals equal the database, and the backup job stores a file", async ({ page, request }) => {
  await signIn(page, "owner"); const u = await one("select id from units where name='Dev Medical'"), to = new Date(Date.now() - 864e5).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const r = await page.request.get(`/api/export?kind=sales&unit=${u.id}&from=2026-01-01&to=${to}`), wb = new ExcelJS.Workbook(); await wb.xlsx.load(new Uint8Array(await r.body()).buffer as ArrayBuffer);
  const ws = wb.worksheets[0], col = (ws.getRow(1).values as string[]).indexOf("Total"); let sum = 0, n = 0; ws.eachRow((x, i) => { const v = x.getCell(col).value; if (i > 1 && typeof v === "number") { sum += v; n++; } });
  const d = await one("select count(*)::int n, sum(total) s from invoices where unit_id=$1 and (created_at at time zone 'Asia/Kolkata')::date<=$2", [u.id, to]);
  expect(n).toBeGreaterThan(5); expect({ n, s: +sum.toFixed(2) }).toEqual({ n: d.n, s: d.s });
  expect((await page.request.get(`/api/export?kind=all&from=2026-01-01&to=${to}`)).status()).toBe(200); expect((await page.request.get(`/api/export?kind=sales&format=pdf&from=2026-01-01&to=${to}`)).headers()["content-type"]).toBe("application/pdf");
  expect((await page.request.get("/api/backup?format=xlsx")).status()).toBe(200);
  const c = await request.get("/api/cron/backup", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }); expect(c.status()).toBe(200); expect((await c.json()).saved.length).toBeGreaterThan(0);
});
test("signed WhatsApp status updates move forward only", async ({ request }) => {
  test.skip(!process.env.WHATSAPP_APP_SECRET, "needs WHATSAPP_APP_SECRET");
  const wa = `wamid.${randomUUID()}`; await pool.query("insert into messages(org_id,unit_id,phone,kind,ref_id,channel,status,wa_id) select org_id,id,'9876500001','invoice',id,'api','sent',$1 from units limit 1", [wa]);
  const send = (status: string) => { const data = JSON.stringify({ entry: [{ changes: [{ value: { statuses: [{ id: wa, status }] } }] }] }); return request.post("/api/whatsapp/webhook", { data, headers: { "content-type": "application/json", "x-hub-signature-256": "sha256=" + createHmac("sha256", process.env.WHATSAPP_APP_SECRET!).update(data).digest("hex") } }); };
  expect((await send("read")).status()).toBe(200); await send("delivered"); expect((await one("select status from messages where wa_id=$1", [wa])).status).toBe("read"); await pool.query("delete from messages where wa_id=$1", [wa]);
});
