import { Effect, type ManagedRuntime } from "effect"
import { OAuthCallbackFailed } from "../domain/error.js"
import { OAuthClient } from "../client.js"

const VISITOR_COOKIE = "awesumgram_visitor_did"

const buildCookie = (did: string): string => {
  const parts = [
    `${VISITOR_COOKIE}=${encodeURIComponent(did)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${60 * 60 * 24 * 30}`,
  ]
  if (process.env.NODE_ENV === "production") parts.push("Secure")
  return parts.join("; ")
}

/**
 * Next.js Route Handler factory for `/oauth/callback`.
 *
 *   GET /oauth/callback?code=...&state=...
 *
 * Exchanges the auth code for tokens (via DPoP), persists the session via
 * OAuthStores, sets an httpOnly cookie pinning the visitor to their DID,
 * and 302-redirects home. The session itself stays in the store — the
 * cookie is just the lookup key.
 *
 * `redirectAfter` (default `/`) controls where the visitor lands.
 */
export const callbackHandler =
  <R, E>(
    runtime: ManagedRuntime.ManagedRuntime<R | OAuthClient, E>,
    options: { redirectAfter?: string } = {},
  ) =>
  async (req: Request): Promise<Response> =>
    runtime.runPromise(
      Effect.gen(function* () {
        const client = yield* OAuthClient
        const url = new URL(req.url)
        const result = yield* Effect.tryPromise({
          try: () => client.callback(url.searchParams),
          catch: (cause) => new OAuthCallbackFailed({ cause }),
        })
        const did = result.session.sub
        const dest = new URL(options.redirectAfter ?? "/", url.origin)
        return new Response(null, {
          status: 302,
          headers: {
            Location: dest.toString(),
            "Set-Cookie": buildCookie(did),
          },
        })
      }).pipe(
        Effect.catchTag("OAuthCallbackFailed", (e: OAuthCallbackFailed) =>
          Effect.succeed(
            Response.json(
              { error: "OAuthCallbackFailed", message: String(e.cause) },
              { status: 400 },
            ),
          ),
        ),
      ),
    )

export const visitorCookieName = (): string => VISITOR_COOKIE
