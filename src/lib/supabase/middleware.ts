import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/lib/types/database";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase/config";

/**
 * Refreshes the Supabase auth session (once per request) and, for signed-in
 * users, forwards the validated user id/email to the server render via request
 * headers so `getSessionUser()` doesn't have to make a second network call to
 * the auth server. Role gating happens in the route-group layouts
 * (`requireCrm` / sales layout), so no profiles query is needed here.
 */
export async function updateSession(request: NextRequest) {
  // Never trust inbound copies of these — set only from the validated user.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete("x-tsg-user-id");
  requestHeaders.delete("x-tsg-user-email");

  let cookiesToSet: { name: string; value: string; options: Record<string, unknown> }[] = [];

  const supabase = createServerClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(list) {
        cookiesToSet = list;
        list.forEach(({ name, value }) => request.cookies.set(name, value));
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const isProtected = path.startsWith("/crm");

  const applyCookies = (res: NextResponse) => {
    cookiesToSet.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
    return res;
  };

  // Unauthenticated users never reach the app shell.
  if (isProtected && !user) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("redirect", path);
    return applyCookies(NextResponse.redirect(url));
  }

  if (user) {
    requestHeaders.set("x-tsg-user-id", user.id);
    if (user.email) requestHeaders.set("x-tsg-user-email", user.email);
  }

  return applyCookies(NextResponse.next({ request: { headers: requestHeaders } }));
}
