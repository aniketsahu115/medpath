import ExcelJS from "exceljs";
import { expect, test } from "@playwright/test";
import { noOverflow, one, pool, signIn } from "./helpers";
const uniq = () => String(Date.now()).slice(-7) + Math.floor(Math.random() * 90 + 10);

test("supplier's Excel bill fills the form; a wrong rate is corrected; the bill is cancelled", async ({ page }) => {
  await signIn(page, "store"); await page.goto("/purchases/new"); const no = "X" + uniq(), bn = "XL" + uniq().slice(-5), wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("bill");
  ws.addRow(["Sample Distributors"]); ws.addRow([]); ws.addRow(["Product Name", "Batch No", "Exp", "Qty", "Free", "PTR", "M.R.P.", "GST%"]); ws.addRow(["crocin  advance", bn, "08/29", 10, 1, 18, 25, 5]); ws.addRow(["Unknown Pill", "U1", "08/29", 5, 0, 1, 2, 5]);
  await page.getByLabel(/Fill from the supplier/).setInputFiles({ name: "b.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from(await wb.xlsx.writeBuffer()) });
  await expect(page.getByText(/1 lines read/)).toBeVisible(); await expect(page.getByText(/Unknown Pill/)).toBeVisible(); await expect(page.getByLabel("Expiry", { exact: true })).toHaveValue("2029-08");
  await page.getByRole("combobox").first().selectOption({ label: "Sample Distributors" }); await page.getByLabel("Supplier bill no").fill(no); await page.getByRole("button", { name: /Save purchase/ }).click();
  const row = page.getByRole("row", { name: new RegExp(no) }); await row.getByRole("link", { name: "Correct" }).click();
  await page.getByLabel("Rate/pack").fill("20"); await page.getByLabel("Packs", { exact: true }).fill("9"); await noOverflow(page); await page.getByRole("button", { name: "Save correction" }).click(); await expect(page.getByText("Enter a reason for the change")).toBeVisible();
  await page.getByLabel(/Reason for the change/).fill("Rate misread"); await page.getByRole("button", { name: "Save correction" }).click(); await expect(page.getByRole("heading", { name: "Purchases" })).toBeVisible();
  expect(await one("select qty, unit_cost from batches where batch_no=$1", [bn])).toEqual({ qty: 200, unit_cost: 0.9 });
  await row.getByRole("link", { name: "Correct" }).click(); await page.getByText("Cancel this purchase").click(); await page.getByLabel(/^Reason \*/).last().fill("Duplicate"); await page.getByRole("button", { name: "Cancel purchase" }).click();
  await expect.poll(async () => (await one("select qty from batches where batch_no=$1", [bn])).qty).toBe(0);
});
test("lab package with calculated LDL and last time's values", async ({ page, browser }) => {
  const name = "Pkg " + uniq(); await pool.query("insert into customers(org_id,name,age,gender) select org_id,$1,50,'M' from members where email='owner@demo.test'", [name]);
  await signIn(page, "lab"); const doc = await (await browser.newContext()).newPage(); await signIn(doc, "doctor"); doc.on("dialog", (d) => d.accept());
  const run = async (tc: string, tg: string) => {
    await page.goto("/lab/new"); await page.getByLabel("Patient").fill(name); await page.getByRole("button", { name: new RegExp(name) }).click(); await page.getByLabel(/Basic Health Check/).check(); await expect(page.getByLabel(/Lipid Profile/).last()).toBeDisabled(); await page.getByRole("button", { name: "Cash 899" }).click(); await page.getByRole("button", { name: "Save booking" }).click(); await page.getByRole("button", { name: "Sample collected" }).click();
    for (const [l, v] of [["Haemoglobin", "14"], ["Total WBC count", "7000"], ["Platelet count", "250000"], ["PCV", "45"], ["Glucose, fasting", "90"], ["Total cholesterol", tc], ["Triglycerides", tg], ["HDL cholesterol", "50"]]) await page.getByLabel(l).fill(v);
    await page.getByRole("button", { name: "Save results" }).click();
  };
  await run("200", "150"); await expect(page.getByLabel("LDL cholesterol")).toHaveText("120"); await expect(page.getByText("Waiting for an authorised signatory")).toBeVisible();
  await doc.goto(page.url()); await doc.getByRole("button", { name: "Verify and sign report" }).click(); await expect(doc.getByRole("link", { name: "Print report" })).toBeVisible();
  await run("180", "450"); const ldl = page.getByRole("textbox", { name: "LDL cholesterol" }); await expect(ldl).toHaveValue(""); await expect(page.getByText(/Last time: 200 on/)).toBeVisible(); await ldl.fill("95"); await page.getByRole("button", { name: "Save results" }).click(); await expect(page.getByText("Waiting for an authorised signatory")).toBeVisible();
  await doc.goto(page.url()); await doc.getByRole("button", { name: "Verify and sign report" }).click(); await expect(doc.getByRole("link", { name: "Print report" })).toBeVisible(); expect((await doc.request.get(`/api/pdf/report/${page.url().split("/").pop()}`)).status()).toBe(200);
});
test("UPI QR on an unpaid bill, then payment and refill reminders", async ({ page, context }) => {
  await context.route("https://wa.me/**", (r) => r.fulfill({ body: "ok" })); const name = "Rem " + uniq();
  await pool.query("insert into customers(org_id,name,phone,wa_consent,wa_reminders) select org_id,$1,'9812345678',true,true from members where email='owner@demo.test'", [name]); await pool.query("update units set upi_id='devmedical@upi' where name='Dev Medical'");
  await signIn(page, "store"); await page.goto("/billing"); await page.getByLabel("Add medicine").fill("ors orange"); await page.getByRole("button", { name: /ORS Orange/ }).click(); await page.getByLabel("Customer").fill(name); await page.getByRole("button", { name: new RegExp(name) }).click(); await page.getByRole("button", { name: /Save bill/ }).click();
  await expect(page.getByAltText(/UPI QR code for ₹22.00/)).toBeVisible(); await page.getByText("Refill reminder").click(); await page.getByLabel(/Remind after/).fill("2"); await page.getByRole("button", { name: "Set reminder" }).click(); await expect(page.getByText(/Refill reminder: /)).toBeVisible();
  await page.goto("/reminders"); const rows = page.getByRole("row", { name: new RegExp(name) }); await expect(rows).toHaveCount(2); await noOverflow(page);
  const pop = page.waitForEvent("popup"); await rows.first().getByRole("button", { name: "WhatsApp reminder" }).click(); await pop; await expect(rows.first().getByText(/Reminded/)).toBeVisible();
  expect(decodeURIComponent((await rows.first().getByRole("link", { name: "Open WhatsApp again" }).getAttribute("href"))!)).toContain("₹22.00 is pending");
});
test("forgotten password: emailed link works once", async ({ page, request }) => {
  const mail = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324", email = `f${uniq()}@demo.test`; await signIn(page, "owner"); await page.goto("/settings"); const add = page.locator("section", { has: page.getByRole("heading", { name: "Add staff" }) });
  await add.getByLabel("Name").fill("Forgetful"); await add.getByLabel("Email").fill(email); await add.getByLabel(/Starting password/).fill("temporary-pass-1"); await add.getByRole("button", { name: "Create login" }).click(); await expect(page.getByRole("row", { name: new RegExp(email) })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click(); await page.getByRole("link", { name: "Forgot password?" }).click(); await expect(page.getByRole("heading", { name: "Forgot your password?" })).toBeVisible(); await page.getByLabel("Email").fill(email); await page.getByRole("button", { name: "Send link" }).click(); await expect(page.getByText(/reset link is on its way/)).toBeVisible();
  let link = ""; await expect.poll(async () => { const l = (await (await request.get(`${mail}/api/v1/search?query=to:${email}`)).json()).messages; if (!l?.length) return ""; const h = (await (await request.get(`${mail}/api/v1/message/${l[0].ID}`)).json()).HTML as string; return (link = h.match(/href="([^"]+reset[^"]+)"/)?.[1].replaceAll("&amp;", "&") ?? ""); }).toContain("/reset?token_hash=");
  const set = async () => { await page.goto(link); await page.getByLabel(/New password/).fill("brand-new-pass-9"); await page.getByLabel(/Type it again/).fill("brand-new-pass-9"); await page.getByRole("button", { name: "Change password" }).click(); };
  await set(); await expect(page.getByText("Password changed. Sign in with the new one.")).toBeVisible(); await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill("brand-new-pass-9"); await page.getByRole("button", { name: "Sign in" }).click(); await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await page.context().clearCookies(); await set(); await expect(page.getByText(/expired or was already used/)).toBeVisible();
});
