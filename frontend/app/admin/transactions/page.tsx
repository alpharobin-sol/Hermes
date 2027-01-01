import { Suspense } from "react"
import { TransactionsPage } from "@/components/admin/pages/transactions"

// Suspense: the page keeps its filters in the address
export default function Page() {
  return (
    <Suspense>
      <TransactionsPage />
    </Suspense>
  )
}
