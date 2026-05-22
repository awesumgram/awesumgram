import { Effect, type ManagedRuntime } from "effect"
import { OAuthClient } from "../client.js"

/**
 * Next.js Route Handler factory for `/client-metadata.json` — the static
 * client metadata JSON that atproto OAuth servers fetch to discover this
 * app's redirect URI / allowed flows. URL must match the `client_id` in
 * the metadata itself (the spec calls for `client_id` to be the URL of
 * this very document, in production).
 */
export const clientMetadataHandler =
  <R, E>(runtime: ManagedRuntime.ManagedRuntime<R | OAuthClient, E>) =>
  async (_req: Request): Promise<Response> =>
    runtime.runPromise(
      Effect.gen(function* () {
        const client = yield* OAuthClient
        return Response.json(client.clientMetadata, {
          headers: { "Cache-Control": "public, max-age=300" },
        })
      }),
    )
