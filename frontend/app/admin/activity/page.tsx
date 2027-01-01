import { Suspense } from "react"
import { ActivityPage } from "@/components/admin/pages/activity"

// Suspense: the page keeps its filters in the address
export default function Page() {
  return (
    <Suspense>
      <ActivityPage />
    </Suspense>
  )
}
