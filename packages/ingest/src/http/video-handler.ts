import { Effect, type ManagedRuntime } from "effect"
import { AuthFailed, IngestFailed } from "../domain/error.js"
import { IngestAuth } from "../auth.js"
import { VideoIngest } from "../video-ingest.js"

/**
 * Factory for the POST video-ingest Next.js Route Handler.
 *
 *   POST /api/ingest/video?caption=<opt>&alt=<opt>
 *   Authorization: Bearer <INGEST_SECRET>
 *   Content-Type: video/mp4 | video/webm | video/quicktime | …
 *   Body: raw video bytes
 *
 * Response (200): { uri, rkey, blobCid, mimeType, size }
 */
export const ingestVideoHandler =
  <R, E>(runtime: ManagedRuntime.ManagedRuntime<R | VideoIngest | IngestAuth, E>) =>
  async (req: Request): Promise<Response> =>
    runtime.runPromise(
      Effect.gen(function* () {
        const auth = yield* IngestAuth
        yield* auth.verifyBearer(req.headers.get("authorization"))

        const mimeType = req.headers.get("content-type") ?? "application/octet-stream"
        if (!mimeType.startsWith("video/")) {
          return Response.json(
            { error: "InvalidRequest", message: `expected video/*, got ${mimeType}` },
            { status: 415 },
          )
        }

        const url = new URL(req.url)
        const caption = url.searchParams.get("caption") ?? undefined
        const alt = url.searchParams.get("alt") ?? undefined

        const buffer = yield* Effect.promise(() => req.arrayBuffer())
        const bytes = new Uint8Array(buffer)

        const ingest = yield* VideoIngest
        const result = yield* ingest.ingestVideo({ bytes, mimeType, caption, alt })

        return Response.json({
          uri: result.uri.toString(),
          rkey: result.rkey,
          blobCid: result.blobCid.toString(),
          mimeType: result.mimeType,
          size: result.size,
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
