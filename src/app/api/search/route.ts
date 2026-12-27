import { db, me, must } from "@/lib/supabase";
import { term } from "@/lib/format";

export async function GET(req: Request) {
  await me();
  const p = new URL(req.url).searchParams, q = term(p.get("q")), c = await db();
  if (p.get("t") === "customers") {
    if (q.length < 2) return Response.json([]);
    return Response.json(must(await c.from("customers").select("id,code,name,phone,age,gender,wa_consent").or(`name.ilike."%${q}%",phone.like."${q}%",code.ilike."${q}%"`).order("name").limit(8)));
  }
  if (q.length < 2 && p.get("t") !== "medicines-all") return Response.json([]);
  // medicines with their sellable batches, earliest expiry first; substitutes match on the generic name
  const rows = must(await c.from("medicines").select("id,name,generic,manufacturer,pack_label,pack_size,gst_rate,schedule,rack,batches(id,batch_no,expiry,mrp,qty)")
    .eq("active", true).or(`name.ilike."%${q}%",generic.ilike."%${q}%",barcode.eq."${q}"`).order("name").limit(12));
  const now = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return Response.json(rows.map((m) => ({ ...m, batches: m.batches.filter((b) => b.qty > 0 && b.expiry > now).sort((a, b) => a.expiry.localeCompare(b.expiry)) })));
}
