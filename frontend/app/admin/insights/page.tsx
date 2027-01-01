import { Suspense } from "react"
import { InsightsPage } from "@/components/admin/pages/insights"

// Suspense: the page keeps its filters in the address
export default function Page() {
  return (
    <Suspense>
      <InsightsPage />
    </Suspense>
  )
}
