"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import ExcelJS from "exceljs";
import { createClient } from "@supabase/supabase-js";
import { adminDb, db, me, must } from "./supabase";
import { messageText, sendTemplate, shareLink, waReady, type ShareKind } from "./share";
import { isUuid, today } from "./format";

export type Result = { error?: string; ok?: string; id?: string; url?: string };
type Json = Record<string, unknown>;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

function friendly(e: { message: string; code?: string }): Result {
  if (e.code === "23505") return { error: "This already exists. Check the name, code or bill number." };
  if (e.code === "42501") return { error: "You do not have permission to do this." };
  if (e.code === "23514" && e.message.includes("upi_id")) return { error: "Enter a valid UPI ID, such as name@bank." };
  if (e.code === "23514") return { error: e.message.includes("phone") ? "Enter a valid 10-digit mobile number." : "One of the values is not allowed. Please check the form." };
  if (e.code?.startsWith("22")) return { error: "One of the values is not in the right format. Please check the form." };
  if (e.code === "P0001" || !e.code) return { error: e.message };
  console.error("database error", e.code, e.message);
  return { error: "Could not save. Please try again." };
}
async function rpc(fn: string, args: Json, ok: string): Promise<Result> {
  await me();
  const { data, error } = await (await db()).rpc(fn, args);
  if (error) return friendly(error);
  revalidatePath("/", "layout");
  return { ok, id: typeof data === "string" ? data : undefined };
}
async function save(table: string, id: string, row: Json, ok: string): Promise<Result> {
  const m = await me(), c = await db();
  const r = isUuid(id) ? await c.from(table).update(row).eq("id", id).select("id") : await c.from(table).insert({ org_id: m.org_id, ...row }).select("id");
  if (r.error) return friendly(r.error);
  if (!r.data.length) return { error: "You do not have permission to change this record." };
  revalidatePath("/", "layout");
  return { ok, id: r.data[0].id };
}

// ---------- session ----------
export async function login(_: Result, f: FormData): Promise<Result> {
  const { error } = await (await db()).auth.signInWithPassword({ email: str(f, "email"), password: String(f.get("password") ?? "") });
  if (error) return { error: error.status === 429 ? "Too many attempts. Wait a few minutes and try again." : "Wrong email or password." };
  redirect("/");
}
export async function logout() { await (await db()).auth.signOut(); redirect("/login"); }
// The reply is the same whether or not the email exists, so nobody can probe for staff accounts.
export async function forgotPassword(_: Result, f: FormData): Promise<Result> {
  const c = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, flowType: "implicit" } });
  const { error } = await c.auth.resetPasswordForEmail(str(f, "email"));
  if (error) console.error("password reset", error.status, error.message);
  return { ok: "If this email has a login, a reset link is on its way. Check spam too. The link works once, for an hour." };
}
export async function resetPassword(_: Result, f: FormData): Promise<Result> {
  const p = String(f.get("password") ?? ""), c = await db();
  if (p.length < 10) return { error: "Use at least 10 characters." };
  if (p !== String(f.get("again") ?? "")) return { error: "The two passwords do not match." };
  const v = await c.auth.verifyOtp({ type: "recovery", token_hash: str(f, "token_hash") });
  if (v.error) return { error: "This link has expired or was already used. Ask for a new one." };
  const { error } = await c.auth.updateUser({ password: p });
  if (error) { await c.auth.signOut(); return { error: `${error.message} Ask for a new link and try again.` }; }
  await c.auth.signOut({ scope: "global" }); // signs out every device, in case someone else had the old password
  redirect("/login?e=reset");
}
export async function changePassword(_: Result, f: FormData): Promise<Result> {
  const m = await me(), c = await db(), p = String(f.get("password") ?? "");
  if (p.length < 10) return { error: "Use at least 10 characters." };
  const chk = await c.auth.signInWithPassword({ email: m.email, password: String(f.get("current") ?? "") });
  if (chk.error) return { error: "Your current password is not correct." };
  const { error } = await c.auth.updateUser({ password: p });
  return error ? { error: error.message } : { ok: "Password changed." };
}

// ---------- plain records ----------
export async function saveCustomer(_: Result, f: FormData): Promise<Result> {
  return save("customers", str(f, "id"), { name: str(f, "name"), phone: str(f, "phone").replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "") || null, age: str(f, "age") ? Number(str(f, "age")) : null,
    gender: str(f, "gender") || null, address: str(f, "address"), notes: str(f, "notes"), wa_consent: f.get("wa_consent") === "on", wa_reminders: f.get("wa_reminders") === "on" }, "Customer saved.");
}
export async function saveDoctor(_: Result, f: FormData): Promise<Result> {
  return save("doctors", str(f, "id"), { name: str(f, "name"), phone: str(f, "phone"), reg_no: str(f, "reg_no"), address: str(f, "address") }, "Doctor saved.");
}
export async function saveSupplier(_: Result, f: FormData): Promise<Result> {
  const m = await me();
  return save("suppliers", str(f, "id"), { unit_id: m.store?.id, name: str(f, "name"), phone: str(f, "phone"), gstin: str(f, "gstin").toUpperCase(), licence_no: str(f, "licence_no"), address: str(f, "address") }, "Supplier saved.");
}
export async function saveMedicine(_: Result, f: FormData): Promise<Result> {
  const m = await me();
  return save("medicines", str(f, "id"), { unit_id: m.store?.id, name: str(f, "name"), generic: str(f, "generic"), manufacturer: str(f, "manufacturer"), pack_label: str(f, "pack_label") || "strip",
    pack_size: Number(str(f, "pack_size") || 1), hsn: str(f, "hsn"), gst_rate: Number(str(f, "gst_rate") || 0), schedule: str(f, "schedule"), reorder_level: Number(str(f, "reorder_level") || 0),
    rack: str(f, "rack"), barcode: str(f, "barcode"), active: f.get("inactive") !== "on" }, "Medicine saved.");
}
export async function addExpense(_: Result, f: FormData): Promise<Result> {
  return save("expenses", "", { unit_id: str(f, "unit_id"), category: str(f, "category"), amount: Number(str(f, "amount")), spent_on: str(f, "spent_on"), note: str(f, "note") }, "Expense added.");
}
export async function deleteExpense(id: string): Promise<Result> {
  const { data, error } = await (await db()).from("expenses").delete().eq("id", id).select("id");
  if (error) return friendly(error);
  if (!data.length) return { error: "Only the owner can delete an expense." };
  revalidatePath("/expenses"); return { ok: "Expense deleted." };
}

// ---------- transactions (all rules live in the database functions) ----------
export const createSale = async (p: Json) => rpc("create_sale", { p }, "Bill saved.");
export const createPurchase = async (p: Json) => rpc("create_purchase", { p }, "Purchase saved.");
export const fixPurchase = async (id: string, p: Json, reason: string) => rpc("fix_purchase", { p_id: id, p, p_reason: reason }, "Purchase corrected.");
export const cancelPurchase = async (_: Result, f: FormData) => rpc("fix_purchase", { p_id: str(f, "id"), p: null, p_reason: str(f, "reason") }, "Purchase cancelled and its stock removed.");
export const savePackage = async (_: Result, f: FormData) => { const m = await me(); return rpc("save_package", { p: { id: str(f, "id"), unit_id: m.lab?.id, name: str(f, "name"), price: Number(str(f, "price")), tests: f.getAll("tests"), active: f.get("inactive") !== "on" } }, "Package saved."); };
export const setRefill = async (_: Result, f: FormData) => {
  const n = Number(str(f, "days")), d = new Date(Date.parse(today()) + n * 864e5);
  if (!Number.isInteger(n) || n < 1 || n > 365) return { error: "Enter the number of days, from 1 to 365." };
  return rpc("set_refill", { p_invoice: str(f, "id"), p_day: d.toISOString().slice(0, 10) }, "Refill reminder set.");
};
export const createBooking = async (p: Json) => rpc("create_booking", { p }, "Booking saved.");
export const saveTest = async (p: Json) => rpc("save_test", { p }, "Test saved.");
export const returnSale = async (invoice: string, items: Json[], mode: string, restock: boolean, reason: string) =>
  rpc("return_sale", { p_invoice: invoice, p_items: items, p_mode: mode, p_restock: restock, p_reason: reason }, "Return saved.");
export const addPayment = async (_: Result, f: FormData) =>
  rpc("add_payment", { p_invoice: str(f, "id"), p_amount: Number(str(f, "amount")), p_mode: str(f, "mode"), p_reference: str(f, "reference") }, "Payment saved.");
export const cancelInvoice = async (_: Result, f: FormData) => rpc("cancel_invoice", { p_invoice: str(f, "id"), p_reason: str(f, "reason"), p_mode: str(f, "mode") }, "Bill cancelled.");
export const adjustStock = async (_: Result, f: FormData) => {
  const n = Math.abs(Number(str(f, "qty"))), reason = str(f, "reason");
  return rpc("adjust_stock", { p_batch: str(f, "batch"), p_delta: reason === "count_add" ? n : -n, p_reason: reason.startsWith("count") ? "count" : reason, p_note: str(f, "note") }, "Stock updated.");
};
export const advanceSample = async (id: string, status: string) => rpc("advance_sample", { p_booking: id, p_status: status }, "Status updated.");
export const saveResults = async (id: string, values: Json[]) => rpc("save_results", { p_booking: id, p_values: values }, "Results saved.");
export const verifyReport = async (id: string) => rpc("verify_report", { p_booking: id }, "Report verified.");
export const reopenReport = async (_: Result, f: FormData) => rpc("reopen_report", { p_booking: str(f, "id"), p_reason: str(f, "reason") }, "Report reopened for correction.");
export const closeMonth = async (_: Result, f: FormData) => rpc("close_month", { p_unit: str(f, "unit_id"), p_month: str(f, "month") + "-01" }, "Month closed.");

// ---------- WhatsApp ----------
export async function share(kind: ShareKind, ref: string, channel: "manual" | "api"): Promise<Result> {
  const m = await me(), c = await db();
  const invoice = kind === "report" ? null : must(await c.from("invoices").select("number,total,paid,due").eq("id", ref).single());
  const booking = kind === "report" ? must(await c.from("bookings").select("number").eq("id", ref).single()) : null;
  const { data: msg, error } = await c.rpc("log_message", { p_kind: kind, p_ref: ref, p_channel: channel });
  if (error) return friendly(error);
  const number = (invoice?.number ?? booking?.number) as string, amount = Number((kind === "payment" ? invoice?.paid : kind === "due" ? invoice?.due : invoice?.total) ?? 0);
  const link = await shareLink(msg, kind === "report" ? "report" : "invoice", ref, m.user_id);
  revalidatePath("/", "layout");
  if (channel === "manual") return { ok: "WhatsApp opened.", url: `https://wa.me/91${msg.phone}?text=${encodeURIComponent(messageText(kind, msg.unit, number, amount, link))}` };
  if (kind === "due" || kind === "refill") return { error: "Reminders are sent manually." };
  const a = adminDb();
  try {
    if (!waReady(msg.wa_phone_id)) throw new Error("Automatic WhatsApp is not set up for this unit yet.");
    const wa_id = await sendTemplate(msg.wa_phone_id, msg.phone, kind, link, number, msg.unit, amount);
    must(await a.from("messages").update({ wa_id, status: "sent", updated_at: new Date().toISOString() }).eq("id", msg.id).select("id"));
    return { ok: "Sent on WhatsApp." };
  } catch (e) {
    await a.from("messages").update({ status: "failed", error: String((e as Error).message).slice(0, 300), updated_at: new Date().toISOString() }).eq("id", msg.id);
    return { error: `WhatsApp message not sent: ${(e as Error).message}` };
  }
}

// ---------- owner settings ----------
async function owner() { const m = await me(); if (m.role !== "owner") throw new Error("Only the owner can do this"); return m; }
export async function saveUnit(_: Result, f: FormData): Promise<Result> {
  await owner();
  return save("units", str(f, "id"), Object.fromEntries(["name", "address", "phone", "email", "gstin", "gst_mode", "licence_no", "footer", "wa_phone_id", "upi_id"].map((k) => [k, str(f, k)])), "Details saved.");
}
export async function addStaff(_: Result, f: FormData): Promise<Result> {
  const m = await owner(), a = adminDb(), role = str(f, "role"), email = str(f, "email").toLowerCase(), password = String(f.get("password") ?? "");
  const unit = role === "store" ? m.store : m.lab;
  if (!["store", "lab", "pathologist"].includes(role) || !unit) return { error: "Choose a role." };
  if (!str(f, "name")) return { error: "Enter a name." };
  if (password.length < 10) return { error: "Use a password of at least 10 characters." };
  if (role === "pathologist" && (!str(f, "qualification") || !str(f, "reg_no"))) return { error: "Enter the pathologist's qualification and registration number." };
  const { data, error } = await a.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) return { error: error.message };
  const r = await a.from("members").insert({ user_id: data.user.id, org_id: m.org_id, unit_id: unit.id, role, name: str(f, "name"), email, qualification: str(f, "qualification"), reg_no: str(f, "reg_no"), can_verify: role === "pathologist" });
  if (r.error) { await a.auth.admin.deleteUser(data.user.id); return friendly(r.error); }
  revalidatePath("/settings"); return { ok: `${str(f, "name")} can now sign in.` };
}
export async function resetStaffPassword(_: Result, f: FormData): Promise<Result> {
  const m = await owner(), a = adminDb(), id = str(f, "id"), password = String(f.get("password") ?? "");
  if (password.length < 10) return { error: "Use a password of at least 10 characters." };
  const { data: s } = await a.from("members").select("name").eq("user_id", id).eq("org_id", m.org_id).neq("role", "owner").maybeSingle();
  if (!s) return { error: "Choose a staff member." };
  const { error } = await a.auth.admin.updateUserById(id, { password });
  return error ? { error: error.message } : { ok: `New password set for ${s.name}. Tell them in person.` };
}
export async function setStaffActive(id: string, active: boolean): Promise<Result> {
  const m = await owner();
  if (id === m.user_id) return { error: "You cannot deactivate yourself." };
  const { data, error } = await adminDb().from("members").update({ active }).eq("user_id", id).eq("org_id", m.org_id).select("user_id");
  if (error || !data.length) return { error: "Could not update this person." };
  revalidatePath("/settings"); return { ok: active ? "Access restored." : "Access removed." };
}

// ---------- supplier bill import: only fills the form, nothing is saved until staff check it ----------
export type BillLine = { med: { id: string; name: string; pack_label: string; pack_size: number; gst_rate: number }; batch_no: string; expiry: string; packs: string; free_packs: string; rate: string; mrp: string; gst_rate: string };
const heads: Record<string, string[]> = { name: ["name", "medicine", "item", "item name", "product", "product name", "description", "particulars"], batch_no: ["batch", "batch no", "batch no.", "batch number"], expiry: ["expiry", "exp", "exp.", "expiry date", "exp date"],
  packs: ["packs", "qty", "qty.", "quantity"], free_packs: ["free", "free qty", "scheme", "free packs"], rate: ["rate", "ptr", "purchase rate", "price", "rate/pack"], mrp: ["mrp", "m.r.p.", "mrp/pack"], gst_rate: ["gst %", "gst%", "gst", "tax %"] };
function month(v: ExcelJS.CellValue, text: string) {
  if (v instanceof Date) return v.toISOString().slice(0, 7);
  const t = text.trim(); let m = t.match(/^(\d{4})[-/](\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2, "0")}`;
  m = t.match(/^(?:\d{1,2}[-/.])?(\d{1,2})[-/.](\d{2}|\d{4})$/); return m && +m[1] >= 1 && +m[1] <= 12 ? `${m[2].length === 2 ? "20" + m[2] : m[2]}-${m[1].padStart(2, "0")}` : "";
}
export async function readBill(f: FormData): Promise<{ error?: string; lines?: BillLine[]; missing?: string[] }> {
  const m = await me(), file = f.get("file"), c = await db();
  if (!m.store || !(file instanceof File) || !file.size) return { error: "Choose an Excel file." };
  if (file.size > 3e6) return { error: "The file is larger than 3 MB." };
  const wb = new ExcelJS.Workbook(); try { await wb.xlsx.load(await file.arrayBuffer()); } catch { return { error: "This is not a readable .xlsx file." }; }
  const ws = wb.worksheets[0]; let at = 0, col: Record<string, number> = {};
  for (let i = 1; ws && i <= Math.min(20, ws.rowCount) && !at; i++) { // supplier files often have an address block above the headings
    const h: Record<string, number> = {}; ws.getRow(i).eachCell((x, n) => { const t = x.text.trim().toLowerCase(); for (const k in heads) if (!h[k] && heads[k].includes(t)) h[k] = n; });
    if (h.name && h.packs) { at = i; col = h; }
  }
  if (!at) return { error: "Could not find a heading row with the medicine name and quantity. Rename the columns to Name, Batch, Expiry, Packs, Free, Rate, MRP and GST %." };
  const meds = new Map<string, BillLine["med"]>();
  for (let n = 0; ; n += 1000) { const r = must(await c.from("medicines").select("id,name,pack_label,pack_size,gst_rate").eq("active", true).order("id").range(n, n + 999)); r.forEach((x) => meds.set(x.name.toLowerCase().replace(/\s+/g, " "), x)); if (r.length < 1000) break; }
  const lines: BillLine[] = [], missing: string[] = [];
  for (let i = at + 1; i <= ws.rowCount && lines.length < 500; i++) {
    const r = ws.getRow(i), g = (k: string) => (col[k] ? r.getCell(col[k]).text.trim() : ""), num = (k: string) => { const t = g(k).replace(/[₹,%\s]/g, ""); return t && !isNaN(Number(t)) ? t : ""; };
    const name = g("name"); if (!name || !num("packs")) continue;
    const med = meds.get(name.toLowerCase().replace(/\s+/g, " ")); if (!med) { missing.push(name); continue; }
    lines.push({ med, batch_no: g("batch_no"), expiry: col.expiry ? month(r.getCell(col.expiry).value, g("expiry")) : "", packs: num("packs"), free_packs: num("free_packs"), rate: num("rate"), mrp: num("mrp"), gst_rate: num("gst_rate") || String(med.gst_rate) });
  }
  return lines.length || missing.length ? { lines, missing } : { error: "No medicine lines were found in this file." };
}

// ---------- medicine import ----------
export async function importMedicines(_: Result, f: FormData): Promise<Result> {
  const m = await me(), file = f.get("file");
  if (!m.store) return { error: "Only the medical store can import medicines." };
  if (!(file instanceof File) || !file.size) return { error: "Choose an Excel file." };
  if (file.size > 3e6) return { error: "The file is larger than 3 MB." };
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(await file.arrayBuffer()); } catch { return { error: "This is not a readable .xlsx file." }; }
  const ws = wb.worksheets[0], head: Record<string, number> = {};
  ws?.getRow(1).eachCell((c, i) => { head[c.text.trim().toLowerCase()] = i; });
  if (!head.name) return { error: 'The first row must have headings, including "Name". Download the template to see them.' };
  const rows: Json[] = [], bad: number[] = [], seen = new Set<string>();
  ws.eachRow((r, i) => {
    if (i === 1) return;
    const g = (k: string) => (head[k] ? r.getCell(head[k]).text.trim() : "");
    const n = (k: string, d: number) => (g(k) === "" ? d : Number(g(k)));
    const name = g("name"); if (!name) return;
    const row = { org_id: m.org_id, unit_id: m.store!.id, name, generic: g("generic"), manufacturer: g("manufacturer"), pack_label: g("pack type") || "strip", pack_size: n("pack size", 10), hsn: g("hsn") || "3004", gst_rate: n("gst %", 5), schedule: (g("schedule") || "OTC").toUpperCase(), reorder_level: n("reorder level", 0), rack: g("rack"), barcode: g("barcode") };
    const valid = Number.isInteger(row.pack_size) && row.pack_size > 0 && row.gst_rate >= 0 && row.gst_rate <= 40 && Number.isInteger(row.reorder_level) && row.reorder_level >= 0 && ["OTC", "H", "H1", "X"].includes(row.schedule) && !seen.has(name);
    seen.add(name); if (valid) rows.push(row); else bad.push(i);
  });
  if (bad.length) return { error: `Nothing was imported. Fix row${bad.length > 1 ? "s" : ""} ${bad.slice(0, 10).join(", ")}: check pack size, GST, schedule (OTC, H, H1, X) and repeated names.` };
  if (!rows.length) return { error: "No medicines found in the file." };
  const { data, error } = await (await db()).from("medicines").upsert(rows, { onConflict: "unit_id,name", ignoreDuplicates: true }).select("id");
  if (error) return friendly(error);
  revalidatePath("/inventory");
  return { ok: `${data.length} added, ${rows.length - data.length} already existed. Enter stock through Purchases.` };
}
