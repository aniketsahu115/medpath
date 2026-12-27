import { adminDb } from "@/lib/supabase";
import { hashToken } from "@/lib/share";
import { invoicePdf, reportPdf } from "@/lib/pdf";

// Public, but only for holders of an unguessable link that has not expired.
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params, a = adminDb();
  const gone = () => new Response("This link has expired or is not valid. Please ask the store or lab to send it again.", { status: 410, headers: { "Cache-Control": "no-store" } });
  const { data: l } = await a.from("share_links").select("kind,ref_id").eq("token_hash", hashToken(token)).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (!l) return gone();
  try {
    const f = l.kind === "invoice" ? await invoicePdf(a, l.ref_id) : await reportPdf(a, l.ref_id);
    return new Response(new Uint8Array(f.buffer), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${f.name}.pdf"`, "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } });
  } catch { return gone(); } // e.g. a report withdrawn for correction
}
