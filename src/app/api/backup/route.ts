import { db, me } from "@/lib/supabase";
import { workbook } from "@/lib/excel";
import { today } from "@/lib/format";

export async function GET(req: Request) {
  await me();
  const { data, error } = await (await db()).rpc("backup_data"); // refuses anyone but the owner
  if (error) return new Response(error.message, { status: 403 });
  const x = new URL(req.url).searchParams.get("format") === "xlsx";
  const body = x ? new Uint8Array(await workbook(Object.entries(data as Record<string, Record<string, unknown>[]>).map(([name, rows]) => ({ name, rows })))) : JSON.stringify(data);
  return new Response(body, { headers: { "Content-Type": x ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/json", "Content-Disposition": `attachment; filename="backup_${today()}.${x ? "xlsx" : "json"}"`, "Cache-Control": "private, no-store" } });
}
