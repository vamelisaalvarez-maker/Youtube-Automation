import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/session-cookie";

/** A quick redirect for signed-out visitors. The real check happens in every page, action and route. */
export function proxy(req: NextRequest) {
  if (req.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  return NextResponse.redirect(new URL("/login", req.url));
}
export const config = { matcher: ["/((?!api|_next|login|setup|go/|l/|.*\\.[a-z]+$).*)"] };
