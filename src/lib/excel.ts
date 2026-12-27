import "server-only";
import ExcelJS from "exceljs";

type Rows = Record<string, unknown>[];
const summable = /^(Gross|Discount|Taxable|CGST|SGST|GST|Total|Returned|Paid|Due|Amount|Sales|Returns|Net sales|Cash|UPI|Card|Cost value|MRP value|Total spent|Less GST|Cost of goods|Stock written off|Expenses|Net profit|Bills)$/;

/** One worksheet per report, with real dates and numbers and a formula total row. */
export async function workbook(sheets: { name: string; rows: Rows }[]) {
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();
  for (const { name, rows } of sheets) {
    const ws = wb.addWorksheet(name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31), { views: [{ state: "frozen", ySplit: 1 }] });
    if (!rows.length) { ws.addRow(["No records"]); continue; }
    const keys = Object.keys(rows[0]);
    ws.columns = keys.map((k) => ({ header: k, key: k, width: Math.min(40, Math.max(k.length, ...rows.slice(0, 200).map((r) => String(r[k] ?? "").length)) + 3) }));
    for (const r of rows) ws.addRow(Object.fromEntries(keys.map((k) => [k, typeof r[k] === "string" && /^\d{4}-\d\d-\d\d$/.test(r[k] as string) ? new Date(r[k] + "T00:00:00Z") : r[k] && typeof r[k] === "object" ? JSON.stringify(r[k]).slice(0, 32000) : r[k]])));
    const last = rows.length + 1;
    keys.forEach((k, i) => {
      const col = ws.getColumn(i + 1);
      if (rows.some((r) => typeof r[k] === "string" && /^\d{4}-\d\d-\d\d$/.test(r[k] as string))) col.numFmt = "dd-mmm-yyyy";
      else if (summable.test(k) && k !== "Bills") col.numFmt = "#,##0.00";
      if (summable.test(k)) ws.getCell(last + 1, i + 1).value = { formula: `SUM(${col.letter}2:${col.letter}${last})`, result: Math.round(rows.reduce((a, r) => a + Number(r[k] ?? 0), 0) * 100) / 100 };
    });
    ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F5C8C" } };
    ws.getRow(last + 1).font = { bold: true };
    if (keys.some((k) => summable.test(k)) && !summable.test(keys[0])) ws.getCell(last + 1, 1).value = "Total";
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: last, column: keys.length } };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
