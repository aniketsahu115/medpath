import { CustomerForm } from "@/components/forms";
import { Card, Head } from "@/components/ui";
import { term } from "@/lib/format";
export const metadata = { title: "Add customer" };
export default async function Page({ searchParams }: PageProps<"/customers/new">) { return <><Head title="Add customer" /><Card className="max-w-2xl"><CustomerForm q={term((await searchParams).q)} /></Card></>; }
