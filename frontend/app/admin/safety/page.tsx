import { Suspense } from "react"
import { SafetyPage } from "@/components/admin/pages/safety"

// Suspense: the page reads ?route= from the address
export default function Page() {
  return (
    <Suspense>
      <SafetyPage />
    </Suspense>
  )
}
