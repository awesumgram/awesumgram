import { Effect, type ManagedRuntime } from "effect"
import { OAuthLoginFailed } from "../domain/error.js"
import { OAuthClient } from "../client.js"

/**
 * Next.js Route Handler factory for `/oauth/login`.
 *
 *   GET /oauth/login?handle=<handle-or-did>
 *
 * Resolves the handle → DID → PDS → auth server, then 302-redirects the
 * visitor to the auth server's authorize endpoint with state + PKCE.
 */
export const loginHandler =
  <R, E>(runtime: ManagedRuntime.ManagedRuntime<R | OAuthClient, E>) =>
  async (req: Request): Promise<Response> =>
    runtime.runPromise(
      Effect.gen(function* () {
        const url = new URL(req.url)
        const handle = url.searchParams.get("handle")
        if (!handle || handle.length === 0) {
          return Response.json(
            { error: "InvalidRequest", message: "missing handle query param" },
            { status: 400 },
          )
        }
        const client = yield* OAuthClient
        const authUrl = yield* Effect.tryPromise({
          try: () => client.authorize(handle, { scope: "atproto" }),
          catch: (cause) => new OAuthLoginFailed({ cause }),
        })
        return Response.redirect(authUrl.toString(), 302)
      }).pipe(
        Effect.catchTag("OAuthLoginFailed", (e: OAuthLoginFailed) =>
          Effect.succeed(
            Response.json(
              { error: "OAuthLoginFailed", message: String(e.cause) },
              { status: 400 },
            ),
          ),
        ),
      ),
    )
