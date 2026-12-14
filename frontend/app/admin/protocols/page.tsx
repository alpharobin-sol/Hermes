import { Suspense } from "react"
import { ProtocolsPage } from "@/components/admin/pages/protocols"

// Suspense: the page keeps its filters in the address
export default function Page() {
  return (
    <Suspense>
      <ProtocolsPage />
    </Suspense>
  )
}
