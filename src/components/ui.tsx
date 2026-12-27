import Link from "next/link";
import type { ReactNode } from "react";

export const Head = ({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) =>
  <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-2xl font-semibold tracking-tight">{title}</h1>{sub && <p className="mt-0.5 text-sm text-mute">{sub}</p>}</div><div className="flex flex-wrap gap-2">{children}</div></div>;
export const Card = ({ title, children, className = "", action }: { title?: string; children: ReactNode; className?: string; action?: ReactNode }) =>
  <section className={`card min-w-0 ${className}`}>{title && <div className="mb-3 flex items-center justify-between gap-2"><h2 className="font-semibold">{title}</h2>{action}</div>}{children}</section>;
type FP = { label: string; name: string; type?: string; value?: string | number | null; required?: boolean; hint?: string; className?: string; [k: string]: unknown };
export const Field = ({ label, name, type = "text", value, hint, className = "", ...rest }: FP) =>
  <label className={className}><span className="label">{label}{rest.required && <span className="text-red-700"> *</span>}</span><input className="input" name={name} type={type} defaultValue={value ?? ""} {...rest} />{hint && <span className="mt-1 block text-xs text-mute">{hint}</span>}</label>;
export const Select = ({ label, name, value, options, className = "", ...rest }: { label: string; name: string; value?: string | null; options: [string, string][]; className?: string; required?: boolean }) =>
  <label className={className}><span className="label">{label}</span><select className="input" name={name} defaultValue={value ?? ""} {...rest}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;
export const PayModes: [string, string][] = [["cash", "Cash"], ["upi", "UPI"], ["card", "Card"]];

const tones: Record<string, string> = { good: "bg-emerald-100 text-emerald-900", warn: "bg-amber-100 text-amber-900", bad: "bg-red-100 text-red-900", info: "bg-sky-100 text-sky-900", plain: "bg-slate-100 text-slate-700" };
const map: Record<string, string> = { verified: "good", delivered: "good", read: "good", sent: "info", opened: "info", queued: "plain", booked: "plain", collected: "info", processing: "info", entered: "warn", cancelled: "bad", failed: "bad", paid: "good", due: "warn", H: "warn", H1: "bad", X: "bad" };
const words: Record<string, string> = { entered: "Awaiting verification", opened: "Opened in WhatsApp", due: "Payment due" };
export const Badge = ({ s, tone }: { s: string; tone?: string }) => <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${tones[tone ?? map[s] ?? "plain"]}`}>{words[s] ?? s[0].toUpperCase() + s.slice(1)}</span>;

export const Table = ({ head, children, empty, count }: { head: (string | [string])[]; children: ReactNode; empty: ReactNode; count: number }) =>
  count ? <div className="-mx-4 overflow-x-auto sm:-mx-5"><table className="table"><thead><tr>{head.map((h, i) => <th key={i} className={Array.isArray(h) ? "n" : ""}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>
    : <p className="py-6 text-center text-sm text-mute">{empty}</p>;
export const Search = ({ q, placeholder, children }: { q?: string; placeholder: string; children?: ReactNode }) =>
  <form className="mb-4 flex flex-wrap gap-2"><input className="input max-w-sm flex-1" type="search" name="q" defaultValue={q} placeholder={placeholder} aria-label={placeholder} />{children}<button className="btn">Search</button></form>;
export const PER_PAGE = 50;
export function Pager({ page, total, query }: { page: number; total: number; query: Record<string, string | undefined> }) {
  const last = Math.max(1, Math.ceil(total / PER_PAGE)); if (last === 1) return null;
  const to = (p: number) => "?" + new URLSearchParams(Object.entries({ ...query, page: String(p) }).filter((e): e is [string, string] => !!e[1]));
  return <nav aria-label="Pages" className="mt-4 flex items-center justify-between text-sm"><span className="text-mute">Page {page} of {last}, {total} records</span><span className="flex gap-2">{page > 1 && <Link className="btn btn-sm" href={to(page - 1)}>Previous</Link>}{page < last && <Link className="btn btn-sm" href={to(page + 1)}>Next</Link>}</span></nav>;
}
export const pageNo = (p: unknown) => Math.min(10000, Math.max(1, parseInt(String(p)) || 1));
export const range = (p: number): [number, number] => [(p - 1) * PER_PAGE, p * PER_PAGE - 1];
export const Denied = () => <Card><p className="py-8 text-center text-mute">This page is not part of your role. Ask the owner if you need access.</p></Card>;
