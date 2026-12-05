"use client"

import { ThemeToggle } from "./ThemeToggle"
import { AlertsSettings } from "./alerts"
import { OnboardingSettings } from "./onboarding"
import { ConsentSetting } from "@/components/consent/consent-banner"

// Settings: how Hermes looks, whether this device gets alerts, the Getting started checklist, and visit counts
export function SettingsPage() {
  return (
    <div className="mx-auto w-full max-w-[640px] px-4 py-6 md:px-8 md:py-10">
      <section className="plaque">
        <div className="plaque-inner">
          <h1 className="border-b border-hairline p-5 font-display text-heading font-bold md:px-6">Settings</h1>
          <div className="flex items-center justify-between gap-4 p-5 md:px-6">
            <div>
              <div className="label-caps">Theme</div>
              <div className="mt-1 text-small text-muted-foreground">Night is the default.</div>
            </div>
            <ThemeToggle />
          </div>
          <div className="border-t border-hairline md:px-1">
            <AlertsSettings />
          </div>
          <div className="border-t border-hairline">
            <OnboardingSettings />
          </div>
          <div className="border-t border-hairline">
            <ConsentSetting />
          </div>
        </div>
      </section>
    </div>
  )
}
