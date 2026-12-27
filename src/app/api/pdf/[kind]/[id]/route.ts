import { db, me } from "@/lib/supabase";
import { invoicePdf, reportPdf } from "@/lib/pdf";
import { isUuid } from "@/lib/format";

export async function GET(req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  await me();
  const { kind, id } = await params;
  if (!isUuid(id) || !["invoice", "report"].includes(kind)) return new Response("Not found", { status: 404 });
  try {
    const c = await db(), size = new URL(req.url).searchParams.get("size") === "thermal" ? "thermal" : "a4";
    const f = kind === "invoice" ? await invoicePdf(c, id, size) : await reportPdf(c, id);
    return new Response(new Uint8Array(f.buffer), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${f.name}.pdf"`, "Cache-Control": "private, no-store" } });
  } catch (e) { console.error("pdf", (e as Error).message); return new Response("This document is not available", { status: 404 }); }
}
