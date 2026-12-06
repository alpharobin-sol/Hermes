"use client"

import type React from "react"

import { AppHeader } from "./app-header"
import { AppFooter } from "./app-footer"
import { LoadingProvider } from "./loading-context"
import WalletAdapterProvider from "@/components/app/providers/WalletAdapterProvider"
import { StatusBanner } from "@/components/status-banner"

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <WalletAdapterProvider>
      <LoadingProvider>
        {/* A tool, like a swap app: a click never paints its text. Docs opt back in, fields always select. */}
        <div className="flex min-h-screen select-none flex-col bg-background">
          <AppHeader />
          {/* An incident or news from the admin, and a pause on deposits */}
          <StatusBanner />
          <main className="flex-1">{children}</main>
          <AppFooter />
        </div>
      </LoadingProvider>
    </WalletAdapterProvider>
  )
}
