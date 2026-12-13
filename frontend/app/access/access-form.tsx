"use client"

import { useActionState, useState } from "react"
import { AlertCircle } from "lucide-react"

import { enterCode, type AccessState } from "./actions"

// Private beta gate (remove before launch). Controlled, so a wrong code stays in the field to fix.
export function AccessForm({ next, initial = "" }: { next: string; initial?: string }) {
  const [state, action, pending] = useActionState<AccessState, FormData>(enterCode, { error: null })
  const [code, setCode] = useState(initial)

  return (
    <form action={action} className="mt-6 text-left">
      <input type="hidden" name="next" value={next} />
      <label htmlFor="access-code" className="label-caps">
        Access code
      </label>
      <input
        id="access-code"
        name="code"
        value={code}
        onChange={(event) => setCode(event.target.value.toUpperCase())}
        placeholder="HERMES-XXXX-XXXX-XXXX"
        autoComplete="off"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        autoFocus={!initial}
        maxLength={40}
        aria-invalid={state.error ? true : undefined}
        aria-describedby={state.error ? "access-error" : undefined}
        className="mt-2 h-12 w-full select-text rounded-row border border-input bg-background px-4 text-center text-lead font-semibold tracking-caps text-foreground outline-none transition-colors duration-150 placeholder:font-normal placeholder:tracking-normal placeholder:text-muted-foreground/70 focus:border-teal aria-[invalid]:border-destructive-line"
      />
      {state.error && (
        <div
          id="access-error"
          role="alert"
          className="mt-3 flex select-text items-start gap-2.5 rounded-row border border-destructive-line bg-destructive-surface px-3.5 py-3 text-small text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{state.error}</span>
        </div>
      )}
      <button type="submit" disabled={pending} className="btn-primary mt-4 pill-44 w-full text-body">
        {pending ? "Checking" : "Open the app"}
      </button>
    </form>
  )
}
