import { Effect, type ManagedRuntime } from "effect"
import { AuthFailed, IngestFailed } from "../domain/error.js"
import { IngestAuth } from "../auth.js"
import { WiggleIngest } from "../wiggle-ingest.js"

/**
 * Factory for the POST wiggle-from-video Next.js Route Handler.
 *
 *   POST /api/ingest/wiggle-from-video
 *     ?startMs=<number>           range start (ms)
 *     &durationMs=<number>        range duration (ms)
 *     &frameCount=<int >= 2>      how many frames to sample
 *     [&caption=...] [&fps=...] [&format=webp|gif]
 *   Authorization: Bearer <INGEST_SECRET>
 *   Content-Type: video/mp4 | video/webm | …
 *   Body: raw video bytes
 *
 * Response (200): { uri, rkey, blobCid, mimeType, size, frameCount, placeholderDataUri }
 */
export const ingestWiggleFromVideoHandler =
  <R, E>(runtime: ManagedRuntime.ManagedRuntime<R | WiggleIngest | IngestAuth, E>) =>
  async (req: Request): Promise<Response> =>
    runtime.runPromise(
      Effect.gen(function* () {
        const auth = yield* IngestAuth
        yield* auth.verifyBearer(req.headers.get("authorization"))

        const url = new URL(req.url)
        const startMs = Number(url.searchParams.get("startMs"))
        const durationMs = Number(url.searchParams.get("durationMs"))
        const frameCount = Number(url.searchParams.get("frameCount"))
        if (
          !Number.isFinite(startMs) ||
          !Number.isFinite(durationMs) ||
          durationMs <= 0 ||
          !Number.isInteger(frameCount) ||
          frameCount < 2
        ) {
          return Response.json(
            {
              error: "InvalidRequest",
              message:
                "require numeric startMs, positive durationMs, integer frameCount >= 2",
            },
            { status: 400 },
          )
        }

        const caption = url.searchParams.get("caption") ?? undefined
        const fpsRaw = url.searchParams.get("fps")
        const fps = fpsRaw ? Number(fpsRaw) : undefined
        const formatRaw = url.searchParams.get("format")
        const format =
          formatRaw === "webp" || formatRaw === "gif" ? formatRaw : undefined

        const mimeType = req.headers.get("content-type") ?? ""
        if (!mimeType.startsWith("video/")) {
          return Response.json(
            { error: "InvalidRequest", message: `expected video/*, got ${mimeType || "(none)"}` },
            { status: 415 },
          )
        }

        const buffer = yield* Effect.promise(() => req.arrayBuffer())
        const videoBytes = new Uint8Array(buffer)

        const ingest = yield* WiggleIngest
        const result = yield* ingest.ingestWiggleFromVideo({
          videoBytes,
          startMs,
          durationMs,
          frameCount,
          caption,
          fps,
          format,
        })

        return Response.json({
          uri: result.uri.toString(),
          rkey: result.rkey,
          blobCid: result.blobCid.toString(),
          mimeType: result.mimeType,
          size: result.size,
          frameCount: result.frameCount,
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
