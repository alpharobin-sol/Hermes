"use client"

import { useEffect } from "react"
import { ThemeToggle } from "./ThemeToggle"
import { AlertsSettings } from "./alerts"
import { OnboardingSettings } from "./onboarding"
import { ConsentSetting } from "@/components/consent/consent-banner"
import { track } from "@/lib/analytics"

// Settings: how Hermes looks, whether this device gets alerts, the Getting started checklist, and analytics.
// Phones and tablets: one column. From 1024px two: theme, Getting started and analytics on the left, alerts (the
// longest) on the right, so the page uses a laptop's width instead of a phone's. No rules between the groups (the
// design audit, 6 Dec 2026: fewer outlines): each group opens with its own label, and on a laptop the alerts sit
// on a plate of their own.
export function SettingsPage() {
  // In-app events (lib/analytics.ts, after Accept All): the page once per visit
  useEffect(() => track("page_viewed", { page: "settings" }), [])
  return (
    <div className="app-frame py-6 md:py-10">
      <section className="panel mx-auto max-w-[640px] lg:max-w-[1200px]">
        <div className="lg:grid lg:grid-cols-2">
          <h1 className="p-5 pb-1 text-heading font-semibold md:px-6 lg:col-span-2">Settings</h1>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 p-5 md:px-6 lg:col-start-1 lg:row-start-2">
            <div className="min-w-0 flex-[1_1_9rem]">
              <div className="label-caps">Theme</div>
              <div className="mt-1 text-small text-muted-foreground">Auto follows your device.</div>
            </div>
            <ThemeToggle />
          </div>
          <div className="md:px-1 lg:col-start-2 lg:row-span-3 lg:row-start-2 lg:m-2 lg:mt-0 lg:rounded-field lg:bg-plate">
            <AlertsSettings />
          </div>
          <div className="lg:col-start-1 lg:row-start-3">
            <OnboardingSettings />
          </div>
          <div className="lg:col-start-1 lg:row-start-4">
            <ConsentSetting />
          </div>
        </div>
      </section>
    </div>
  )
}
