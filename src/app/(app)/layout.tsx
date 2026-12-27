import { LiveRefresh } from "@/components/client";
import { Nav } from "@/components/nav";
import { logout } from "@/lib/actions";
import { me } from "@/lib/supabase";
export default async function Layout({ children }: LayoutProps<"/">) {
  const m = await me();
  return <div className="lg:grid lg:min-h-dvh lg:grid-cols-[15rem_1fr]">
    <aside className="flex items-center justify-between border-b border-line bg-white px-4 py-3 lg:sticky lg:top-0 lg:h-dvh lg:flex-col lg:items-stretch lg:justify-start lg:gap-5 lg:overflow-auto lg:border-r lg:border-b-0">
      <div className="flex min-w-0 items-center gap-3 lg:px-3 lg:pt-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="" className="h-10 w-auto shrink-0" /><div className="min-w-0"><p className="text-lg leading-tight font-semibold tracking-tight text-brand">MedPath</p>{m.units.map((u) => <p key={u.id} className="truncate text-xs text-mute">{u.name}</p>)}</div></div>
      <Nav kinds={m.units.map((u) => u.kind)} owner={m.role === "owner"} />
      <form action={logout} className="flex items-center gap-3 lg:mt-auto lg:justify-between lg:px-3"><span className="hidden min-w-0 truncate text-sm sm:block">{m.name}</span><button className="link text-sm">Sign out</button></form>
    </aside>
    <main className="mx-auto w-full max-w-7xl min-w-0 px-4 pt-5 pb-24 sm:px-6 lg:pb-10"><LiveRefresh />{children}</main>
  </div>;
}
