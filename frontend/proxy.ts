import { NextResponse, type NextRequest } from "next/server"

import { ACCESS_COOKIE, gateOn, passWorks } from "@/lib/access"

// Private beta gate (owner's call, 8 Dec 2026; remove before launch with lib/access.ts and app/access): /app and its
// pages need an access code, one browser per code. Without a working pass (lib/access.ts) the visitor lands on /access,
// which brings them back to the page they asked for. The landing page, the route pages, Docs, Status and the brand
// page stay open.
export async function proxy(request: NextRequest) {
  if (!gateOn() || (await passWorks(request.cookies.get(ACCESS_COOKIE)?.value))) return NextResponse.next()

  const url = request.nextUrl.clone()
  url.pathname = "/access"
  url.search = ""
  url.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search)
  const response = NextResponse.redirect(url)
  response.headers.set("Cache-Control", "no-store")
  return response
}

export const config = {
  // /app/:path* matches /app itself. The admin host never serves /app.
  matcher: [{ source: "/app/:path*", missing: [{ type: "host", value: "admin\\..+" }] }],
}
