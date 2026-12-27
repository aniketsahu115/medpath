import { MedicineForm } from "@/components/forms";
import { Card, Denied, Head } from "@/components/ui";
import { me } from "@/lib/supabase";
export const metadata = { title: "Add medicine" };
export default async function Page() { return (await me()).store ? <><Head title="Add medicine" sub="Stock is added afterwards, through a purchase" /><Card><MedicineForm /></Card></> : <Denied />; }
