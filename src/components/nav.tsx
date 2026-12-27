"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { BarChart3, BellRing, Package, Boxes, FlaskConical, History, LayoutDashboard, Menu, MessageCircle, ReceiptText, Stethoscope, Settings, ShoppingCart, TestTubes, Truck, Users, Wallet } from "lucide-react";

const all = [
  ["/", "Dashboard", LayoutDashboard, ""], ["/billing", "New bill", ShoppingCart, "store"], ["/lab", "Lab bookings", FlaskConical, "lab"], ["/invoices", "Bills", ReceiptText, ""],
  ["/customers", "Customers", Users, ""], ["/doctors", "Doctors", Stethoscope, ""], ["/inventory", "Inventory", Boxes, "store"], ["/purchases", "Purchases", Truck, "store"], ["/lab/tests", "Test catalogue", TestTubes, "lab"],
  ["/lab/packages", "Test packages", Package, "lab"], ["/reminders", "Reminders", BellRing, ""], ["/expenses", "Expenses", Wallet, ""], ["/reports", "Reports", BarChart3, ""], ["/messages", "WhatsApp history", MessageCircle, ""], ["/audit", "Audit log", History, "owner"], ["/settings", "Settings", Settings, ""],
] as const;

export function Nav({ kinds, owner }: { kinds: string[]; owner: boolean }) {
  const path = usePathname(), box = useRef<HTMLDetailsElement>(null);
  useEffect(() => { if (box.current) box.current.open = false; }, [path]);
  const items = all.filter(([, , , k]) => !k || (k === "owner" ? owner : kinds.includes(k)));
  const best = items.filter(([h]) => h === "/" ? path === "/" : path === h || path.startsWith(h + "/")).sort((a, b) => b[0].length - a[0].length)[0]?.[0];
  const main = items.slice(0, 4);
  const link = ([h, t, I]: (typeof items)[number], cls: string) => <Link key={h} href={h} aria-current={best === h ? "page" : undefined} className={cls}><I aria-hidden className="size-5 shrink-0" />{t}</Link>;
  return <>
    <nav aria-label="Main" className="hidden gap-0.5 lg:grid">{items.map((i) => link(i, "flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-wash aria-[current]:bg-sky-100 aria-[current]:font-semibold aria-[current]:text-brand-dark"))}</nav>
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
      {main.map((i) => link(i, "flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] text-mute aria-[current]:font-semibold aria-[current]:text-brand"))}
      <details ref={box} className="group"><summary className="flex min-h-14 list-none flex-col items-center justify-center gap-1 text-[11px] text-mute"><Menu aria-hidden className="size-5" />More</summary>
        <div className="absolute inset-x-0 bottom-full grid max-h-[70dvh] grid-cols-2 gap-1 overflow-auto border-t border-line bg-white p-3 shadow-[0_-8px_24px_rgb(15_23_42/0.12)]">{items.slice(4).map((i) => link(i, "flex min-h-12 items-center gap-3 rounded-lg px-3 text-sm aria-[current]:bg-sky-100 aria-[current]:font-semibold"))}</div></details>
    </nav></>;
}
