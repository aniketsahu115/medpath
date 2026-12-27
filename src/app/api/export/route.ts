import { db, me } from "@/lib/supabase";
import { workbook } from "@/lib/excel";
import { tablePdf } from "@/lib/pdf";
import { day, isDate, isUuid, reportKinds } from "@/lib/format";

export async function GET(req: Request) {
  const m = await me(), p = new URL(req.url).searchParams, c = await db();
  const from = p.get("from"), to = p.get("to"), unit = isUuid(p.get("unit")) ? p.get("unit") : null, kind = p.get("kind") ?? "";
  if (!isDate(from) || !isDate(to) || from > to) return new Response("Choose a valid date range", { status: 400 });
  const allowed = Object.entries(reportKinds).filter(([, r]) => (!r.owner || m.role === "owner") && (!r.unit || m[r.unit]));
  const kinds = kind === "all" ? allowed : allowed.filter(([k]) => k === kind);
  if (!kinds.length) return new Response("Unknown report", { status: 404 });
  const sheets = await Promise.all(kinds.map(async ([k, r]) => {
    const { data, error } = await c.rpc("report", { p_kind: k, p_unit: unit, p_from: from, p_to: to });
    if (error) throw new Error(error.message);
    return { name: r.title, rows: data as Record<string, unknown>[] };
  }));
  const pdf = p.get("format") === "pdf" && kind !== "all";
  const name = `${kind === "all" ? "all-reports" : sheets[0].name.replace(/\W+/g, "-").toLowerCase()}_${from}_${to}`;
  const unitName = m.units.find((u) => u.id === unit)?.name ?? m.units.map((u) => u.name).join(" and ");
  const body = pdf ? await tablePdf(sheets[0].name, `${unitName}   |   ${day(from)} to ${day(to)}`, sheets[0].rows) : await workbook(sheets);
  return new Response(new Uint8Array(body), { headers: { "Content-Type": pdf ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}.${pdf ? "pdf" : "xlsx"}"`, "Cache-Control": "private, no-store" } });
}
