"use client"

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react"
import { AlertTriangle, ShieldAlert } from "lucide-react"
import { cn } from "@/lib/utils"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"

// The admin's confirm card (owner's ask, 15 Dec 2026: the browser's own "admin.hermesagg.xyz says" box looked foreign
// and blocked the page). A card in the dashboard's keyline: a title that names the change, what it does, Cancel and
// the change itself. Cancel comes first and takes focus, so Enter never confirms by accident; Escape, a tap outside
// and Cancel all answer no. On a phone it docks as a bottom sheet like every Hermes dialog.
//
//   const confirm = useConfirm()
//   if (!(await confirm({ title: "Revoke this key?", body: "...", action: "Revoke key", tone: "danger" }))) return

export interface ConfirmOptions {
  title: string
  body?: ReactNode
  action: string // the confirm button's label: the change itself, such as "Turn on" or "Revoke key"
  cancel?: string
  tone?: "default" | "sensitive" | "danger" // sensitive: shares more than before; danger: stops something at once
}

const ConfirmContext = createContext<(options: ConfirmOptions) => Promise<boolean>>(async () => false)
export const useConfirm = () => useContext(ConfirmContext)

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<ConfirmOptions | null>(null)
  const [open, setOpen] = useState(false)
  const resolver = useRef<((ok: boolean) => void) | null>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  const answer = useCallback((ok: boolean) => {
    resolver.current?.(ok)
    resolver.current = null
    setOpen(false)
  }, [])

  const confirm = useCallback((options: ConfirmOptions) => {
    // A second ask while one is open answers the first with no
    resolver.current?.(false)
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve
      setPending(options)
      setOpen(true)
    })
  }, [])

  const tone = pending?.tone ?? "default"
  const Icon = tone === "danger" ? AlertTriangle : ShieldAlert

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Dialog open={open} onOpenChange={(next) => !next && answer(false)}>
        <DialogContent
          showCloseButton={false}
          className="gap-0 rounded-card border-hairline bg-card p-5 shadow-dialog sm:max-w-md sm:p-6"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            cancelRef.current?.focus()
          }}
        >
          {pending && (
            <>
              <div className="flex items-start gap-3">
                {tone !== "default" && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-0.5 grid size-9 shrink-0 place-items-center rounded-full",
                      tone === "danger" ? "bg-destructive-surface text-destructive" : "bg-warning-surface text-warning"
                    )}
                  >
                    <Icon className="size-4" />
                  </span>
                )}
                <div className="min-w-0">
                  <DialogTitle className="text-lead font-semibold">{pending.title}</DialogTitle>
                  {pending.body ? (
                    <DialogDescription asChild>
                      <div className="mt-1.5 text-body text-muted-foreground">{pending.body}</div>
                    </DialogDescription>
                  ) : (
                    <DialogDescription className="sr-only">Confirm or cancel this change</DialogDescription>
                  )}
                </div>
              </div>
              <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button type="button" ref={cancelRef} onClick={() => answer(false)} className="btn-soft pill-40 justify-center text-body max-sm:w-full">
                  {pending.cancel ?? "Cancel"}
                </button>
                <button
                  type="button"
                  onClick={() => answer(true)}
                  className={cn(
                    "pill-40 justify-center text-body max-sm:w-full",
                    tone === "danger" ? "pill bg-destructive font-semibold text-background transition-[filter] duration-150 hover:brightness-110" : "btn-primary"
                  )}
                >
                  {pending.action}
                </button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </ConfirmContext.Provider>
  )
}
