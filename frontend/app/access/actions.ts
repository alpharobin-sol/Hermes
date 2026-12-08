"use server"

import { cookies } from "next/headers"
import { redirect } from "next/navigation"

import { ACCESS_COOKIE, ACCESS_MAX_AGE, codeWorks, normalizeCode, safeNext } from "@/lib/access"

export type AccessState = { error: string | null }

// Private beta gate (remove before launch): checks the code and keeps it in an HttpOnly cookie for 30 days
export async function enterCode(_state: AccessState, form: FormData): Promise<AccessState> {
  const input = String(form.get("code") ?? "").slice(0, 64)
  const next = safeNext(String(form.get("next") ?? ""))
  if (!input.trim()) return { error: "Enter your access code." }

  const code = normalizeCode(input)
  if (!code || !(await codeWorks(code))) {
    // A pause on a wrong code, so a script can't try many quickly
    await new Promise((resolve) => setTimeout(resolve, 400))
    return { error: "That code doesn't work. Check it and try again." }
  }

  const jar = await cookies()
  jar.set(ACCESS_COOKIE, code, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: ACCESS_MAX_AGE,
  })
  redirect(next)
}
