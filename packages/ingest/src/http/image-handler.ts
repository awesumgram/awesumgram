import { Effect, type ManagedRuntime } from "effect"
import { AuthFailed, IngestFailed } from "../domain/error.js"
import { IngestAuth } from "../auth.js"
import { Ingest } from "../ingest.js"

/**
 * Factory for the POST image-ingest Next.js Route Handler.
 *
 * Phone-side contract:
 *   POST /api/ingest/image?caption=<optional>
 *   Authorization: Bearer <INGEST_SECRET>
 *   Content-Type: image/jpeg | image/png | image/webp | ...
 *   Body: raw image bytes
 *
 * Response (200):
 *   { uri, rkey, blobCid, mimeType, size, placeholderDataUri }
 */
export const ingestImageHandler =
  <R, E>(runtime: ManagedRuntime.ManagedRuntime<R | Ingest | IngestAuth, E>) =>
  async (req: Request): Promise<Response> =>
    runtime.runPromise(
      Effect.gen(function* () {
        const auth = yield* IngestAuth
        yield* auth.verifyBearer(req.headers.get("authorization"))

        const mimeType = req.headers.get("content-type") ?? "application/octet-stream"
        const caption = new URL(req.url).searchParams.get("caption") ?? undefined

        const buffer = yield* Effect.promise(() => req.arrayBuffer())
        const bytes = new Uint8Array(buffer)

        const ingest = yield* Ingest
        const result = yield* ingest.ingestImage({ bytes, mimeType, caption })

        return Response.json({
          uri: result.uri.toString(),
          rkey: result.rkey,
          blobCid: result.blobCid.toString(),
          mimeType: result.mimeType,
          size: result.size,
          placeholderDataUri: result.placeholderDataUri,
        })
      }).pipe(
        Effect.catchTag("AuthFailed", (e: AuthFailed) =>
          Effect.succeed(Response.json({ error: e.reason }, { status: 401 })),
        ),
        Effect.catchTag("IngestFailed", (e: IngestFailed) =>
          Effect.succeed(
            Response.json({ error: `ingest failed (${e.op})` }, { status: 500 }),
          ),
        ),
      ),
    )
