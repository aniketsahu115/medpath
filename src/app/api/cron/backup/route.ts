import { gzipSync } from "node:zlib";
import { adminDb, must } from "@/lib/supabase";
import { safeEqual } from "@/lib/share";
import { today } from "@/lib/format";

// Nightly copy of every record into private storage; keeps 30 days. Scheduled in vercel.json.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !safeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`)) return new Response("Unauthorised", { status: 401 });
  const a = adminDb(), saved: string[] = [];
  for (const o of must(await a.from("organizations").select("id"))) {
    const data = must(await a.rpc("backup_org", { p_org: o.id })), path = `${o.id}/${today()}.json.gz`;
    must(await a.storage.from("backups").upload(path, gzipSync(JSON.stringify(data)), { contentType: "application/gzip", upsert: true }));
    saved.push(path);
    const cutoff = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const old = must(await a.storage.from("backups").list(o.id, { limit: 1000 })).filter((f) => /^\d{4}-\d\d-\d\d\.json\.gz$/.test(f.name) && f.name.slice(0, 10) < cutoff);
    if (old.length) must(await a.storage.from("backups").remove(old.map((f) => `${o.id}/${f.name}`)));
  }
  return Response.json({ saved });
}
