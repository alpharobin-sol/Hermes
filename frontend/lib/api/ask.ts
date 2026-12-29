import { getFullUrl } from "./yield-api"

// Hermes didn't answer: the connection dropped, or the API is down or restarting. Asking again can work, where a
// refusal (too large, not enough SOL) would only repeat. The Android app says the same words.
export class NoAnswer extends Error {
  constructor() {
    super("Hermes didn't answer. Check your connection and try again.")
    this.name = "NoAnswer"
  }
}

// One POST to Hermes: its answer, its own refusal in its own words, or NoAnswer
export async function askHermes<T>(path: string, body: unknown, fallback: string, signal?: AbortSignal): Promise<T> {
  let res: Response
  try {
    res = await fetch(getFullUrl(path), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    })
  } catch (err) {
    if (signal?.aborted) throw err
    throw new NoAnswer()
  }
  const json = await res.json().catch(() => ({}))
  if (res.ok && json?.success) return json.data as T
  if (!json?.error && res.status >= 500) throw new NoAnswer()
  throw new Error(json?.error || fallback)
}
