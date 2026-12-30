import { Suspense } from "react"
import { JourneysPage } from "@/components/admin/pages/journeys"

// Suspense: the page keeps its filters in the address
export default function Page() {
  return (
    <Suspense>
      <JourneysPage />
    </Suspense>
  )
}
