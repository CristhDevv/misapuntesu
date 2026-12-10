import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth-constants";

const PROTECTED_PREFIXES = [
  "/subjects",
  "/books",
  "/schedule",
  "/grades",
  "/live",
  "/sessions",
  "/flashcards",
  "/dosis",
  "/cohort",
  "/pre-parcial",
];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasSessionCookie = Boolean(request.cookies.get(SESSION_COOKIE_NAME)?.value);

  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );

  if (isProtected && !hasSessionCookie) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/subjects/:path*",
    "/books/:path*",
    "/schedule/:path*",
    "/grades/:path*",
    "/live/:path*",
    "/live",
    "/sessions/:path*",
    "/sessions",
    "/flashcards/:path*",
    "/flashcards",
    "/dosis/:path*",
    "/dosis",
    "/cohort/:path*",
    "/cohort",
    "/pre-parcial/:path*",
  ],
};
