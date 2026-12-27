import ExcelJS from "exceljs";
import { expect, test } from "@playwright/test";
import { one, signIn } from "./helpers";
const uniq = () => String(Date.now()).slice(-7) + Math.floor(Math.random() * 90 + 10);

test("search never offers results from the previous text, and scanning adds the exact barcode", async ({ page }) => {
  const code = "890" + uniq(), med = await one("select id from medicines where name='Pan 40'"); await signIn(page, "store");
  await page.goto(`/inventory/${med.id}`); await page.getByText("Edit medicine").click(); await page.getByLabel("Barcode").fill(code); await page.getByRole("button", { name: "Save medicine" }).click(); await expect(page.getByText("Medicine saved.")).toBeVisible();
  await page.goto("/billing"); const box = page.getByLabel("Add medicine");
  await box.fill("dolo"); await expect(page.getByRole("button", { name: /Dolo 650/ })).toBeVisible();
  await box.fill("azithral"); await expect(page.getByRole("button", { name: /Dolo 650/ })).toHaveCount(0, { timeout: 50 }); await page.getByRole("button", { name: /Azithral 500/ }).click(); await expect(page.getByLabel("Units")).toHaveCount(1);
  await box.fill(code); await box.press("Enter"); await expect(page.locator("li", { hasText: "Pan 40" }).getByLabel("Units")).toHaveValue("15");
});
test("store: import medicines, receive a purchase, write off damage", async ({ page }) => {
  await signIn(page, "store"); const name = `Import ${uniq()}`, wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("a"); ws.addRow(["Name", "Generic", "Pack size", "GST %", "Schedule"]); ws.addRow([name, "Testamol", 10, 5, "OTC"]);
  const file = async () => ({ name: "m.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await wb.xlsx.writeBuffer()) });
  await page.goto("/inventory"); await page.getByText("Import medicines from Excel").click(); await page.getByLabel("Excel file").setInputFiles(await file()); await page.getByRole("button", { name: "Import", exact: true }).click(); await expect(page.getByText(/^1 added/)).toBeVisible();
  await page.goto("/purchases/new"); await page.getByRole("combobox").first().selectOption({ label: "Sample Distributors" }); await page.getByLabel("Supplier bill no").fill(`P-${uniq()}`);
  await page.getByLabel("Add medicine").fill(name); await page.getByRole("button", { name: new RegExp(name) }).click();
  for (const [l, v] of [["Batch no", "e2e1"], ["Expiry", "2029-02"], ["Packs", "5"], ["Free", "1"], ["Rate/pack", "20"], ["MRP/pack", "30"]]) await page.getByLabel(l, { exact: true }).fill(v);
  await page.getByRole("button", { name: /Save purchase/ }).click(); await expect(page.getByRole("heading", { name: "Purchases" })).toBeVisible();
  const b = await one("select b.qty, b.expiry::text, b.medicine_id from batches b join medicines m on m.id=b.medicine_id where m.name=$1", [name]); expect(b).toMatchObject({ qty: 60, expiry: "2029-02-28" });
  await page.goto(`/inventory/${b.medicine_id}`); await page.getByLabel(/^Units \*/).fill("4"); await page.getByLabel(/^Note/).fill("Broken"); await page.getByRole("button", { name: "Update stock" }).click(); await expect(page.getByText("-4", { exact: true })).toBeVisible();
});
test("owner: add staff, who can sign in until access is removed", async ({ page, browser }) => {
  await signIn(page, "owner"); await page.goto("/settings"); const email = `t${uniq()}@demo.test`, card = page.locator("section", { has: page.getByRole("heading", { name: "Add staff" }) });
  await card.getByLabel("Name").fill("Temp Clerk"); await card.getByLabel("Email").fill(email); await card.getByLabel(/Starting password/).fill("temporary-pass-1"); await card.getByRole("button", { name: "Create login" }).click();
  const row = page.getByRole("row", { name: new RegExp(email) }); await expect(row).toBeVisible();
  const p = await (await browser.newContext()).newPage(); const go = async () => { await p.goto("/login"); await p.getByLabel("Email").fill(email); await p.getByLabel("Password").fill("temporary-pass-1"); await p.getByRole("button", { name: "Sign in" }).click(); };
  await go(); await expect(p.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  page.on("dialog", (d) => d.accept()); await row.getByRole("button", { name: "Remove access" }).click(); await expect(row.getByText("No access")).toBeVisible();
  await p.goto("/customers"); await expect(p.getByText("This login is not active")).toBeVisible();
});
test("lab: edit the catalogue; owner: add and delete an expense", async ({ page, browser }) => {
  await signIn(page, "lab"); await page.goto("/lab/tests/new"); const code = "T" + uniq(); await page.getByLabel("Code").fill(code); await page.getByLabel("Test name").fill("Trial " + code); await page.getByLabel("Price (₹)").fill("99"); await page.getByLabel("Result name").fill("Value"); await page.getByLabel("Low").fill("1"); await page.getByLabel("High").fill("2"); await page.getByRole("button", { name: "Save test" }).click(); await expect(page.getByRole("link", { name: "Trial " + code })).toBeVisible();
  const o = await (await browser.newContext()).newPage(); await signIn(o, "owner"); await o.goto("/expenses"); const cat = "Cat" + uniq(); await o.getByLabel("Category").fill(cat); await o.getByLabel("Amount").fill("10"); await o.getByRole("button", { name: "Add expense" }).click(); const row = o.getByRole("row", { name: new RegExp(cat) }); await expect(row).toBeVisible(); o.on("dialog", (d) => d.accept()); await row.getByRole("button", { name: "Delete" }).click(); await expect(row).toHaveCount(0);
});
test("doctor details are saved and offered when billing", async ({ page }) => {
  await signIn(page, "store"); await page.goto("/doctors"); const name = "Dr T" + uniq(), card = page.locator("section", { has: page.getByRole("heading", { name: "Add doctor" }) });
  await card.getByLabel("Name").fill(name); await card.getByLabel("Phone").fill("9000000009"); await card.getByLabel("Registration no").fill("R1"); await card.getByLabel(/Clinic address/).fill("Lane 1"); await card.getByRole("button", { name: "Save doctor" }).click(); await expect(page.getByText("Doctor saved.")).toBeVisible();
  await page.goto("/billing"); await page.getByLabel("Add medicine").fill("cefixime"); await page.getByRole("button", { name: /Cefixime 200/ }).click(); await page.getByLabel(/^Doctor \*/).fill(name); await expect(page.getByLabel(/^Doctor's address/)).toHaveValue("Lane 1");
});
test("owner resets a staff password", async ({ page, browser }) => {
  await signIn(page, "owner"); await page.goto("/settings"); const email = `r${uniq()}@demo.test`, add = page.locator("section", { has: page.getByRole("heading", { name: "Add staff" }) }), re = page.locator("section", { has: page.getByRole("heading", { name: "Reset a staff password" }) });
  await add.getByLabel("Name").fill(email); await add.getByLabel("Email").fill(email); await add.getByLabel(/Starting password/).fill("temporary-pass-1"); await add.getByRole("button", { name: "Create login" }).click(); await expect(page.getByRole("row", { name: new RegExp(email) })).toBeVisible();
  await re.getByLabel("Staff member").selectOption({ label: email }); await re.getByLabel(/New password/).fill("changed-pass-22"); await re.getByRole("button", { name: "Set new password" }).click(); await expect(page.getByText(/New password set for/)).toBeVisible();
  const p = await (await browser.newContext()).newPage(); await p.goto("/login"); await p.getByLabel("Email").fill(email);
  await p.getByLabel("Password").fill("temporary-pass-1"); await p.getByRole("button", { name: "Sign in" }).click(); await expect(p.getByText("Wrong email or password.")).toBeVisible();
  await p.getByLabel("Password").fill("changed-pass-22"); await p.getByRole("button", { name: "Sign in" }).click(); await expect(p.getByRole("heading", { name: "Dashboard" })).toBeVisible();
});
test("an open dashboard picks up a change from another device", async ({ page }) => {
  await signIn(page, "owner"); await one("insert into customers(org_id,name) select org_id,'Sync' from members where email='owner@demo.test' returning id");
  const n = (await one("select count(*)::int n from customers c join members m on m.org_id=c.org_id where m.email='owner@demo.test'")).n; await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await expect(page.locator("a[href='/customers'].card p").nth(1)).toHaveText(new RegExp(`^(${n}|${n + 1}|${n + 2})$`));
});
