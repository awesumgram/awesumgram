import { cookies } from "next/headers"
import { Effect } from "effect"
import { OAuthClient } from "@awesumgram/atproto-oauth"
import { runtime } from "./pds"

const VISITOR_COOKIE = "awesumgram_visitor_did"

export interface VisitorSession {
  readonly did: string
  readonly handle?: string
}

/**
 * Returns the current visitor's restored OAuth session, if any. Reads the
 * cookie set by /oauth/callback, restores from the OAuthStores session, and
 * returns the DID (+ handle when discoverable via the session).
 *
 * Returns null when there's no cookie or the session no longer exists in
 * the store (e.g. it was cleared, or tokens are unrecoverable).
 */
export const getVisitorSession = async (): Promise<VisitorSession | null> => {
  const store = await cookies()
  const c = store.get(VISITOR_COOKIE)
  if (!c) return null
  const did = c.value
  try {
    return await runtime.runPromise(
      Effect.gen(function* () {
        const client = yield* OAuthClient
        const sess = yield* Effect.tryPromise({
          try: () => client.restore(did),
          catch: (cause) => cause,
        })
        return {
          did: sess.sub,
          handle: undefined,
        } satisfies VisitorSession
      }),
    )
  } catch {
    return null
  }
}

export const visitorCookieName = (): string => VISITOR_COOKIE
