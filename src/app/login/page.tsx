import Link from "next/link";
import { ActionForm, Note } from "@/components/client";
import { Field } from "@/components/ui";
import { login } from "@/lib/actions";
export const metadata = { title: "Sign in" };
export default async function Login({ searchParams }: PageProps<"/login">) {
  const { e } = await searchParams;
  return <main className="grid min-h-dvh place-items-center p-4"><div className="w-full max-w-sm">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src="/logo.png" alt="" className="mb-5 h-20 w-auto" />
    <h1 className="text-2xl font-semibold tracking-tight">Sign in to MedPath</h1><p className="mt-1 mb-6 text-sm text-mute">Medical store and pathology lab</p>
    {e && <div className="mb-3"><Note r={e === "reset" ? { ok: "Password changed. Sign in with the new one." } : { error: "This login is not active. Ask the owner for access." }} /></div>}
    <ActionForm action={login} submit="Sign in"><Field label="Email" name="email" type="email" autoComplete="username" required /><Field label="Password" name="password" type="password" autoComplete="current-password" required /></ActionForm>
    <p className="mt-4"><Link className="link text-sm" href="/forgot">Forgot password?</Link></p>
  </div></main>;
}
