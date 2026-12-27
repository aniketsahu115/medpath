import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Refreshes the login cookie and sends signed-out visitors to /login.
// Real permission checks happen in the pages and, finally, in the database.
export async function proxy(req: NextRequest) {
  let res = NextResponse.next({ request: req });
  const c = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (all) => {
        all.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        all.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
  });
  const { data } = await c.auth.getUser();
  if (!data.user && !["/login", "/forgot", "/reset"].includes(req.nextUrl.pathname)) return NextResponse.redirect(new URL("/login", req.url));
  return res;
}

export const config = { matcher: ["/((?!_next/|s/|api/whatsapp/|api/cron/|icon|logo.png|apple-icon|favicon|manifest|sw.js|offline.html).*)"] };
