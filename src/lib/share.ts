import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { adminDb, must } from "./supabase";
import { inr } from "./format";

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export const safeEqual = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
export const validSignature = (raw: string, header: string | null, secret: string) => !!header && safeEqual(header, "sha256=" + createHmac("sha256", secret).update(raw).digest("hex"));

/** A private link to one PDF that stops working after 7 days. */
export async function shareLink(m: { org_id: string; unit_id: string }, kind: "invoice" | "report", ref: string, by: string) {
  const token = randomBytes(24).toString("base64url");
  must(await adminDb().from("share_links").insert({ token_hash: hashToken(token), org_id: m.org_id, unit_id: m.unit_id, kind, ref_id: ref, created_by: by, expires_at: new Date(Date.now() + 7 * 864e5).toISOString() }).select("kind"));
  return `${(process.env.APP_URL ?? "").replace(/\/$/, "")}/s/${token}`;
}

export type ShareKind = "invoice" | "payment" | "report" | "due" | "refill";
export const messageText = (kind: string, unit: string, number: string, amount: number, link: string) => ({
  invoice: `Namaste, your bill ${number} from ${unit} is ready. Total: ${inr(amount)}.\nDownload (valid 7 days): ${link}`,
  payment: `Namaste, ${unit} has received ${inr(amount)} for bill ${number}. Thank you.\nBill (valid 7 days): ${link}`,
  due: `Namaste, a reminder from ${unit}: ${inr(amount)} is pending on bill ${number}. If you have already paid, please ignore this.\nBill (valid 7 days): ${link}`,
  // names no medicine, in case someone else sees the phone
  refill: `Namaste, a reminder from ${unit}: it may be time to refill the items on your bill ${number}. Reply here if you would like us to keep them ready.\nBill (valid 7 days): ${link}`,
  report: `Namaste, your lab report ${number} from ${unit} is ready.\nDownload (valid 7 days): ${link}\nPlease share it with your doctor.`,
}[kind]!);

export const waReady = (phoneId: string) => !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_APP_SECRET && phoneId);

/** Sends an approved template with the PDF attached. Returns Meta's message id. */
export async function sendTemplate(phoneId: string, to: string, kind: "invoice" | "payment" | "report", link: string, number: string, unit: string, amount: number) {
  const params = kind === "report" ? [unit, number] : [unit, number, inr(amount)];
  const res = await fetch(`https://graph.facebook.com/v23.0/${phoneId}/messages`, {
    method: "POST", signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: "91" + to, type: "template", template: {
      name: process.env[`WHATSAPP_TEMPLATE_${kind.toUpperCase()}`], language: { code: process.env.WHATSAPP_TEMPLATE_LANG ?? "en" },
      components: [{ type: "header", parameters: [{ type: "document", document: { link, filename: `${number.replaceAll("/", "-")}.pdf` } }] },
        { type: "body", parameters: params.map((text) => ({ type: "text", text })) }] } }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j?.error?.message ?? `WhatsApp returned ${res.status}`);
  return j.messages[0].id as string;
}
