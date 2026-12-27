import Link from "next/link";
import { ActionForm, Note } from "@/components/client";
import { Field } from "@/components/ui";
import { resetPassword } from "@/lib/actions";
export const metadata = { title: "New password" };
// The link is spent only when the form is submitted, so email scanners that open links cannot use it up.
export default async function Page({ searchParams }: PageProps<"/reset">) { const t = String((await searchParams).token_hash ?? ""); return <main className="grid min-h-dvh place-items-center p-4"><div className="w-full max-w-sm"><h1 className="mb-6 text-2xl font-semibold tracking-tight">Choose a new password</h1>{t ? <ActionForm action={resetPassword} submit="Change password"><input type="hidden" name="token_hash" value={t} /><Field label="New password" name="password" type="password" minLength={10} autoComplete="new-password" required hint="At least 10 characters" /><Field label="Type it again" name="again" type="password" minLength={10} autoComplete="new-password" required /></ActionForm> : <Note r={{ error: "This link is not complete. Open it again from the email." }} />}<p className="mt-4"><Link className="link text-sm" href="/forgot">Send a new link</Link></p></div></main>; }
