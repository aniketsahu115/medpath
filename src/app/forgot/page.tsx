import Link from "next/link";
import { ActionForm } from "@/components/client";
import { Field } from "@/components/ui";
import { forgotPassword } from "@/lib/actions";
export const metadata = { title: "Forgot password" };
export default function Page() { return <main className="grid min-h-dvh place-items-center p-4"><div className="w-full max-w-sm"><h1 className="mb-1 text-2xl font-semibold tracking-tight">Forgot your password?</h1><p className="mb-6 text-sm text-mute">We will email you a link to set a new one. Staff can also ask the owner to reset it.</p><ActionForm action={forgotPassword} submit="Send link"><Field label="Email" name="email" type="email" autoComplete="username" required /></ActionForm><p className="mt-4"><Link className="link text-sm" href="/login">Back to sign in</Link></p></div></main>; }
