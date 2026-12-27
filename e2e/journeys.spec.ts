import { expect, test } from "@playwright/test";
import { noOverflow, one, signIn } from "./helpers";

test("store: add a customer, bill, take payment, share, return", async ({ page, context }) => {
  await context.route("https://wa.me/**", (r) => r.fulfill({ body: "whatsapp" }));
  await signIn(page, "store");
  const phone = "98" + String(Date.now()).slice(-8), name = `Tester ${phone.slice(-4)} अनिता`;
  await page.goto("/customers/new");
  await page.getByLabel("Name").fill(name); await page.getByLabel("WhatsApp number").fill("+91 " + phone);
  await page.getByLabel("Age").fill("40"); await page.getByLabel("Gender").selectOption("F"); await page.getByLabel(/agrees to receive/).check();
  await page.getByRole("button", { name: "Save customer" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();

  await page.goto("/billing");
  await page.getByLabel("Add medicine").fill("dolo");
  await page.getByRole("button", { name: /Dolo 650/ }).click();
  await page.getByLabel("Units").fill("20"); await page.getByLabel("Disc %").fill("10");
  await page.getByLabel("Customer").fill(phone.slice(0, 7)); await page.getByRole("button", { name: new RegExp(phone) }).click();
  // 34 x 20/15 = 45.33, less 10% = 40.80, rounds to 41
  const save = page.getByRole("button", { name: /Save bill/ });
  await expect(save).toContainText("₹41.00");
  await page.getByRole("button", { name: "Cash 41" }).click(); await noOverflow(page); await save.click();
  await expect(page.getByText("Bill saved and stock updated.")).toBeVisible();
  const id = page.url().match(/invoices\/([0-9a-f-]+)/)![1];
  expect(await one("select total, paid, due, customer_name from invoices where id=$1", [id])).toEqual({ total: 41, paid: 41, due: 0, customer_name: name });
  for (const u of [`/api/pdf/invoice/${id}`, `/api/pdf/invoice/${id}?size=thermal`]) { const r = await page.request.get(u); expect(r.headers()["content-type"]).toBe("application/pdf"); expect((await r.body()).subarray(0, 4).toString()).toBe("%PDF"); }

  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: "WhatsApp bill" }).click(); await popup;
  const href = await page.getByRole("link", { name: "Open WhatsApp again" }).getAttribute("href");
  expect(href).toContain(`https://wa.me/91${phone}`);
  const link = decodeURIComponent(href!).match(/https?:\/\/\S+\/s\/[\w-]+/)![0];
  const anon = await (await context.browser()!.newContext()).request.get(link);
  expect(anon.status()).toBe(200); expect(anon.headers()["content-type"]).toBe("application/pdf");

  await page.getByText("Return items").click(); await page.getByLabel(/Return quantity/).fill("20"); await page.getByLabel("Reason").fill("Not needed");
  await page.getByRole("button", { name: "Save return" }).click();
  await expect.poll(async () => (await one("select returned, paid from invoices where id=$1", [id]))).toEqual({ returned: 41, paid: 0 });
});

test("store: Schedule H1 needs the prescriber, and typed values survive the refusal", async ({ page }) => {
  await signIn(page, "store"); await page.goto("/billing");
  await page.getByLabel("Add medicine").fill("cefixime"); await page.getByRole("button", { name: /Cefixime 200/ }).click(); await page.getByLabel("Units").fill("1");
  await page.getByRole("button", { name: "Cash 11" }).click(); await page.getByRole("button", { name: /Save bill/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Schedule H1" })).toBeVisible();
  await page.getByLabel(/Or name only/).fill("Walk In Patient"); await page.getByLabel(/^Doctor \*/).fill("Dr S Mehta"); await page.getByRole("button", { name: /Save bill/ }).click();
  await expect(page.getByText("Bill saved and stock updated.")).toBeVisible();
});

test("lab: book, collect, enter, verify, share, correct", async ({ page, browser, isMobile }) => {
  await signIn(page, "lab"); await page.goto("/lab/new");
  await page.getByLabel("Patient").fill("Ravi"); await page.getByRole("button", { name: /Ravi Kumar/ }).click();
  await page.getByLabel(/^Complete Blood Count/).check(); await page.getByLabel(/^Fasting Blood Sugar/).check(); await page.getByRole("button", { name: "UPI 430" }).click(); await noOverflow(page);
  await page.getByRole("button", { name: "Save booking" }).click(); await page.getByRole("button", { name: "Sample collected" }).click();
  await page.getByLabel("Haemoglobin").fill("10.2"); await page.getByLabel("Total WBC count").fill("7000"); await page.getByLabel("Platelet count").fill("250000"); await page.getByLabel("PCV").fill("45"); await page.getByLabel("Glucose, fasting").fill("131");
  await expect(page.getByText("Low", { exact: true })).toBeVisible(); await expect(page.getByText("High", { exact: true })).toBeVisible(); await noOverflow(page);
  await page.getByRole("button", { name: "Save results" }).click();
  await expect(page.getByText("Waiting for an authorised signatory")).toBeVisible();
  const url = page.url(), id = url.split("/").pop()!;
  expect((await page.request.get(`/api/pdf/report/${id}`)).status()).toBe(404); // no unverified report can be printed
  const doc = await (await browser.newContext(isMobile ? { viewport: { width: 412, height: 839 } } : {})).newPage();
  await signIn(doc, "doctor"); await doc.goto(url); doc.on("dialog", (d) => d.accept());
  await doc.getByRole("button", { name: "Verify and sign report" }).click(); await expect(doc.getByRole("link", { name: "Print report" })).toBeVisible();
  expect((await page.request.get(`/api/pdf/report/${id}`)).headers()["content-type"]).toBe("application/pdf");
  await doc.getByRole("button", { name: "WhatsApp report" }).click();
  const link = decodeURIComponent((await doc.getByRole("link", { name: "Open WhatsApp again" }).getAttribute("href"))!).match(/https?:\/\/\S+\/s\/[\w-]+/)![0];
  expect((await page.request.get(link)).status()).toBe(200);
  await doc.reload(); await doc.getByText("Correct this report").click(); await doc.getByLabel("Reason").fill("Recheck"); await doc.getByRole("button", { name: "Reopen for correction" }).click();
  await expect(doc.getByText(/Withdrawn: Recheck/)).toBeVisible();
  expect((await page.request.get(link)).status()).toBe(410); // withdrawn report is no longer reachable
});

test("owner: every page opens without errors or sideways scrolling", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await signIn(page, "owner");
  const med = await one("select id from medicines where name='Dolo 650 Tablet'"), inv = await one("select id from invoices where kind='sale' and number like 'MED/%' limit 1"), bk = await one("select b.id from bookings b join invoices i on i.id=b.invoice_id where i.number like 'LAB/%' limit 1"), cu = await one("select id from customers where name='Asha Verma'"), te = await one("select id from tests where code='CBC'");
  for (const p of ["/", "/billing", "/invoices?show=due", `/invoices/${inv.id}`, "/customers?q=asha", `/customers/${cu.id}`, "/inventory", `/inventory/${med.id}`, "/inventory/new", "/purchases", "/purchases/new", "/suppliers", "/doctors", "/lab?q=ravi", "/lab?q=98765", "/lab/new", `/lab/${bk.id}`, "/lab/tests", `/lab/tests/${te.id}`, "/lab/tests/new", "/lab/packages", "/reminders", "/expenses", "/messages", "/audit", "/settings", ...["daily", "sales", "pathology", "customers", "stock", "low_stock", "expiry", "dues", "purchases", "gst", "h1", "expenses", "profit"].map((k) => `/reports?kind=${k}`)]) {
    const r = await page.goto(p); expect(r!.status(), p).toBe(200); await expect(page.locator("main h1").first(), p).toBeVisible(); await expect(page.getByText("could not be loaded"), p).toHaveCount(0); await noOverflow(page);
  }
  expect(errors).toEqual([]);
});
