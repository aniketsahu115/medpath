import { adminDb } from "@/lib/supabase";
import { safeEqual, validSignature } from "@/lib/share";

export async function GET(req: Request) {
  const p = new URL(req.url).searchParams, t = process.env.WHATSAPP_VERIFY_TOKEN;
  return t && p.get("hub.mode") === "subscribe" && safeEqual(p.get("hub.verify_token") ?? "", t) ? new Response(p.get("hub.challenge")) : new Response("Forbidden", { status: 403 });
}

const before: Record<string, string[]> = { sent: ["queued"], delivered: ["queued", "sent"], read: ["queued", "sent", "delivered"], failed: ["queued", "sent"] };
export async function POST(req: Request) {
  const raw = await req.text(), secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret || !validSignature(raw, req.headers.get("x-hub-signature-256"), secret)) return new Response("Forbidden", { status: 403 });
  const a = adminDb();
  type S = { id: string; status: string; errors?: { title?: string; message?: string }[] };
  const list: S[] = (JSON.parse(raw).entry ?? []).flatMap((e: { changes?: { value?: { statuses?: S[] } }[] }) => (e.changes ?? []).flatMap((c) => c.value?.statuses ?? []));
  for (const s of list) if (before[s.status]) { // updates can arrive out of order, so a status never moves backwards
    const { error } = await a.from("messages").update({ status: s.status, error: s.errors?.[0]?.message ?? s.errors?.[0]?.title ?? "", updated_at: new Date().toISOString() }).eq("wa_id", s.id).in("status", before[s.status]);
    if (error) return new Response("Retry", { status: 500 });
  }
  return new Response("ok");
}
