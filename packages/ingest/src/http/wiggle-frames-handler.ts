import { Effect, type ManagedRuntime } from "effect"
import { AuthFailed, IngestFailed } from "../domain/error.js"
import { IngestAuth } from "../auth.js"
import { WiggleIngest } from "../wiggle-ingest.js"

/**
 * Factory for the POST per-frame-blob wiggle Next.js Route Handler.
 *
 *   POST /api/ingest/wiggle-frames
 *     ?caption=<opt>&fps=<opt>&direction=<forward|ping-pong>
 *   Authorization: Bearer <INGEST_SECRET>
 *   Content-Type: multipart/form-data
 *   Body: 2+ "frames" parts (image/png|jpeg), in playback order
 *
 * Stores each frame as its own blob and writes a com.awesumgram.feed.wiggle
 * custom record. Pairs with the <Wiggle /> React component for autoplay-
 * friendly client-side playback (mobile Safari).
 *
 * Response (200): { uri, rkey, frameCids: string[], frameCount, placeholderDataUri }
 */
export const ingestWiggleFramesHandler =
  <R, E>(runtime: ManagedRuntime.ManagedRuntime<R | WiggleIngest | IngestAuth, E>) =>
  async (req: Request): Promise<Response> =>
    runtime.runPromise(
      Effect.gen(function* () {
        const auth = yield* IngestAuth
        yield* auth.verifyBearer(req.headers.get("authorization"))

        const url = new URL(req.url)
        const caption = url.searchParams.get("caption") ?? undefined
        const fpsRaw = url.searchParams.get("fps")
        const fps = fpsRaw ? Number(fpsRaw) : undefined
        const dirRaw = url.searchParams.get("direction")
        const direction =
          dirRaw === "forward" || dirRaw === "ping-pong" ? dirRaw : undefined

        const form = yield* Effect.tryPromise({
          try: () => req.formData(),
          catch: (cause) => new IngestFailed({ op: "parseForm", cause }),
        })

        const frames: Uint8Array[] = []
        let frameMimeType: string | undefined
        for (const [key, value] of form.entries()) {
          if (key !== "frames" || !(value instanceof File)) continue
          const buf = yield* Effect.promise(() => value.arrayBuffer())
          frames.push(new Uint8Array(buf))
          if (!frameMimeType && value.type) frameMimeType = value.type
        }

        const ingest = yield* WiggleIngest
        const result = yield* ingest.ingestWiggleFrames({
          frames,
          frameMimeType,
          caption,
          fps,
          direction,
        })

        return Response.json({
          uri: result.uri.toString(),
          rkey: result.rkey,
          frameCids: result.frameCids,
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
