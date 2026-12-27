import { notFound } from "next/navigation";
import { TestForm } from "@/components/billing";
import { Denied, Head } from "@/components/ui";
import { isUuid } from "@/lib/format";
import { db, me } from "@/lib/supabase";
export const metadata = { title: "Test" };
export default async function Page({ params }: PageProps<"/lab/tests/[id]">) {
  const { id } = await params, m = await me(); if (!m.lab) return <Denied />; if (id === "new") return <><Head title="Add test" /><TestForm unitId={m.lab.id} /></>; if (!isUuid(id)) notFound();
  const { data: t } = await (await db()).from("tests").select("*,test_params(name,uom,ranges,seq,calc)").eq("id", id).order("seq", { referencedTable: "test_params" }).maybeSingle(); if (!t) notFound();
  return <><Head title={t.name} sub="Changes apply to new bookings only" /><TestForm unitId={m.lab.id} test={t} /></>;
}
