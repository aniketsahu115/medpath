const tz = "Asia/Kolkata";
const money = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const inr = (n: number | string | null | undefined) => (Number(n ?? 0) < 0 ? "-₹" : "₹") + money.format(Math.abs(Number(n ?? 0)));
export const num = (n: number | string | null | undefined) => money.format(Number(n ?? 0));
export const day = (d: string | null | undefined) => d ? new Date(d.length === 10 ? d + "T00:00:00+05:30" : d).toLocaleDateString("en-IN", { timeZone: tz, day: "2-digit", month: "short", year: "numeric" }) : "";
export const dateTime = (d: string | null | undefined) => d ? new Date(d).toLocaleString("en-IN", { timeZone: tz, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
export const expiry = (d: string | null | undefined) => d ? `${d.slice(5, 7)}/${d.slice(2, 4)}` : "";
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: tz });
export const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
export const isUuid = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/i.test(s);
/** Text safe to place inside a PostgREST or() filter. */
export const term = (s: unknown) => String(Array.isArray(s) ? s[0] : s ?? "").replace(/[^\p{L}\p{N}\p{M} /.-]/gu, "").trim().slice(0, 60);
/** "1 strip + 5" style quantity. */
export const packs = (q: number, size: number, label: string) => size === 1 ? `${q} ${label}` : [Math.floor(q / size) && `${Math.floor(q / size)} ${label}`, q % size && `${q % size} loose`].filter(Boolean).join(" + ") || "0";
export const SAMPLE_STEPS = ["booked", "collected", "processing", "entered", "verified", "delivered"] as const;
export const reportKinds: Record<string, { title: string; dated: boolean; unit?: "store" | "lab"; owner?: boolean }> = {
  daily: { title: "Daily sales", dated: true }, sales: { title: "Medical sales", dated: true, unit: "store" },
  pathology: { title: "Pathology revenue", dated: true, unit: "lab" }, customers: { title: "Customers", dated: true },
  stock: { title: "Medicine stock", dated: false, unit: "store" }, low_stock: { title: "Low stock", dated: false, unit: "store" },
  expiry: { title: "Expiry (up to end date)", dated: true, unit: "store" }, dues: { title: "Pending payments", dated: false },
  purchases: { title: "Purchases", dated: true, unit: "store" }, gst: { title: "GST summary", dated: true },
  h1: { title: "Schedule H1 register", dated: true, unit: "store" }, expenses: { title: "Expenses", dated: true },
  profit: { title: "Profit", dated: true, owner: true },
};
