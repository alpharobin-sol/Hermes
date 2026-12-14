import { Suspense } from "react"
import { WalletsPage } from "@/components/admin/pages/wallets"

// Suspense: the page keeps its filters and the open wallet in the address
export default function Page() {
  return (
    <Suspense>
      <WalletsPage />
    </Suspense>
  )
}
