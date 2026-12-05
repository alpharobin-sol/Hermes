"use client"

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react"
import { adminFetch, onSessionChange, readSession, writeSession, type AdminSession } from "@/lib/admin/api"

interface SessionContext {
  session: AdminSession | null
  ready: boolean // the stored session has been read (the browser only)
  signIn: (session: AdminSession) => void
  signOut: () => Promise<void>
}

const Context = createContext<SessionContext>({ session: null, ready: false, signIn: () => undefined, signOut: async () => undefined })

export function AdminSessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AdminSession | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    setSession(readSession())
    setReady(true)
    return onSessionChange(setSession)
  }, [])

  // Signed out on the server (expired, idle, reset by the owner, wallet taken out of ADMIN_WALLETS): the next request
  // answers 401 and adminFetch clears the session. A check every minute catches it while the page sits open.
  useEffect(() => {
    if (!session) return
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void adminFetch("/me").catch(() => undefined)
    }, 60_000)
    return () => clearInterval(timer)
  }, [session])

  const signIn = useCallback((next: AdminSession) => writeSession(next), [])
  const signOut = useCallback(async () => {
    await adminFetch("/auth/sign-out", { method: "POST" }).catch(() => undefined)
    writeSession(null)
  }, [])

  return <Context.Provider value={{ session, ready, signIn, signOut }}>{children}</Context.Provider>
}

export const useAdminSession = () => useContext(Context)
