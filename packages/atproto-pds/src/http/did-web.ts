import { Effect, type ManagedRuntime } from "effect"
import { DidDocumentBuilder } from "@awesumgram/atproto-identity"

/**
 * Factory for the `/.well-known/did.json` Next.js Route Handler.
 *
 * Usage in a Next.js app:
 * ```ts
 * // apps/web/app/.well-known/did.json/route.ts
 * import { ManagedRuntime } from "effect"
 * import { didWebHandler } from "@awesumgram/atproto-pds/http"
 * import { myPdsLayer } from "@/lib/pds"
 *
 * const runtime = ManagedRuntime.make(myPdsLayer)
 * export const GET = didWebHandler(runtime)
 * ```
 *
 * The runtime must provide `DidDocumentBuilder` (plus anything else); it's
 * built once at module-init (not per-request) so layer constructors run once.
 */
export const didWebHandler =
  <R, E>(runtime: ManagedRuntime.ManagedRuntime<R | DidDocumentBuilder, E>) =>
  async (_req: Request): Promise<Response> => {
    const doc = await runtime.runPromise(
      Effect.flatMap(DidDocumentBuilder, (b) => b.build),
    )
    return Response.json(doc, {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=300, s-maxage=300",
      },
    })
  }
