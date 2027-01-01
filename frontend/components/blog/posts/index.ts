import type { ReactNode } from "react"

import { body as chasing } from "./chasing-the-top-rate"
import { body as howLong } from "./how-long-a-yield-lasts"
import { body as apy } from "./how-to-read-an-apy"
import { body as score } from "./reading-a-safety-score"
import { body as highest } from "./the-highest-rate"
import { body as stakingToken } from "./what-a-staking-token-is"
import { body as goWrong } from "./what-can-go-wrong"
import { body as depositsLeave } from "./when-deposits-leave"
import { body as comesFrom } from "./where-solana-yield-comes-from"

// A post's words, one piece for each section its entry in lib/posts.ts names
export type PostBody = Record<string, ReactNode>

export const BODIES: Record<string, PostBody> = {
  "when-deposits-leave": depositsLeave,
  "chasing-the-top-rate": chasing,
  "how-long-a-yield-lasts": howLong,
  "what-can-go-wrong": goWrong,
  "the-highest-rate": highest,
  "what-a-staking-token-is": stakingToken,
  "reading-a-safety-score": score,
  "how-to-read-an-apy": apy,
  "where-solana-yield-comes-from": comesFrom,
}
