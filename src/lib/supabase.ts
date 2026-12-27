import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!, key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

/** Database client acting as the signed-in user: row-level security applies. */
export const db = cache(async () => {
  const jar = await cookies();
  return createServerClient(url, key, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (all) => { try { all.forEach(({ name, value, options }) => jar.set(name, value, options)); } catch { /* read-only in pages; proxy.ts refreshes */ } },
    },
  });
});

/** Bypasses row-level security. Only for share links, webhooks, backups and staff accounts. */
export const adminDb = () => createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });

export type Unit = { id: string; org_id: string; kind: "store" | "lab"; name: string; address: string; phone: string; email: string; gstin: string; gst_mode: string; licence_no: string; invoice_prefix: string; footer: string; wa_phone_id: string; upi_id: string };
export type Me = { user_id: string; org_id: string; unit_id: string | null; role: "owner" | "store" | "lab" | "pathologist"; name: string; email: string; can_verify: boolean; units: Unit[]; store?: Unit; lab?: Unit };

/** The signed-in staff member, or a redirect to login. */
export const me = cache(async (): Promise<Me> => {
  const c = await db();
  const { data } = await c.auth.getUser();
  if (!data.user) redirect("/login");
  const { data: m } = await c.from("members").select("*").eq("user_id", data.user.id).eq("active", true).maybeSingle();
  if (!m) redirect("/login?e=inactive");
  const { data: all } = await c.from("units").select("*").order("kind", { ascending: false });
  const units = ((all ?? []) as Unit[]).filter((u) => !m.unit_id || u.id === m.unit_id);
  return { ...m, units, store: units.find((u) => u.kind === "store"), lab: units.find((u) => u.kind === "lab") } as Me;
});

/** Unwrap a Supabase result, failing loudly instead of showing an empty screen. */
export function must<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}
