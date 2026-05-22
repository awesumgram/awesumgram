import { Config, Context, Effect, Layer, Option, Schema } from "effect"
import { Nsid } from "@awesumgram/atproto-primitives/domain"
import { BlobStorage, Repo } from "@awesumgram/atproto-pds"
import { BlurPlaceholder, BrandingConfig, ImageBrander } from "@awesumgram/image"
import { Wiggle } from "@awesumgram/wiggle"
import { IngestFailed } from "./domain/error.js"
import { logoField, type LogoPlacement } from "./logo.js"

const POST_COLLECTION = Schema.decodeSync(Nsid)("app.bsky.feed.post")
const WIGGLE_COLLECTION = Schema.decodeSync(Nsid)("com.awesumgram.feed.wiggle")

const make = Effect.gen(function* () {
  const repo = yield* Repo
  const blobs = yield* BlobStorage
  const wiggle = yield* Wiggle
  const placeholder = yield* BlurPlaceholder
  const brander = yield* ImageBrander
  const brandText = yield* Config.string("INGEST_BRAND_TEXT").pipe(Config.option)

  /**
   * If INGEST_BRAND_TEXT is set, brand each frame BEFORE wiggle assembly /
   * per-frame storage. The animated webp output would otherwise be
   * un-brandable (sharp flattens animation when composing overlays).
   */
  const brandFrames = (
    frames: ReadonlyArray<Uint8Array>,
  ): Effect.Effect<ReadonlyArray<Uint8Array>, unknown> => {
    if (Option.isNone(brandText)) return Effect.succeed(frames)
    const config = Schema.decodeSync(BrandingConfig)({ text: brandText.value })
    return Effect.all(
      frames.map((bytes) =>
        brander
          .brand({ bytes }, config)
          .pipe(Effect.map((branded) => branded.bytes)),
      ),
      { concurrency: "unbounded" },
    )
  }

  const ingestWiggle = (input: {
    frames: ReadonlyArray<Uint8Array>
    caption?: string
    fps?: number
    format?: "webp" | "gif"
    logo?: LogoPlacement
  }) =>
    Effect.gen(function* () {
      if (input.frames.length < 2) {
        return yield* Effect.fail(
          new IngestFailed({
            op: "ingestWiggle",
            cause: new Error(`wiggle needs at least 2 frames; got ${input.frames.length}`),
          }),
        )
      }

      // Placeholder from the ORIGINAL first frame (smaller, no brand chrome).
      const placeholderDataUri = yield* placeholder.generate({ bytes: input.frames[0]! })

      // Brand each frame before assembly (no-op if INGEST_BRAND_TEXT unset).
      const branded = yield* brandFrames(input.frames)

      const out = yield* wiggle.generate(branded, {
        fps: input.fps,
        format: input.format,
      })

      const blobRef = yield* blobs.putBlob(out.bytes, out.mimeType)

      const result = yield* repo.createRecord({
        collection: POST_COLLECTION,
        record: {
          $type: "app.bsky.feed.post",
          text: input.caption ?? "",
          createdAt: new Date().toISOString(),
          embed: {
            $type: "app.bsky.embed.images",
            images: [
              {
                alt: input.caption ?? "",
                image: {
                  $type: "blob",
                  ref: { $link: blobRef.cid.toString() },
                  mimeType: out.mimeType,
                  size: blobRef.size,
                },
              },
            ],
          },
          ...logoField(input.logo),
        },
      })

      return {
        uri: result.uri,
        rkey: result.rkey,
        blobCid: blobRef.cid,
        size: blobRef.size,
        mimeType: out.mimeType,
        frameCount: out.frameCount,
        placeholderDataUri,
      }
    }).pipe(Effect.mapError((cause) => new IngestFailed({ op: "ingestWiggle", cause })))

  const ingestWiggleFromVideo = (input: {
    videoBytes: Uint8Array
    startMs: number
    durationMs: number
    frameCount: number
    caption?: string
    fps?: number
    format?: "webp" | "gif"
  }) =>
    Effect.gen(function* () {
      const frames = yield* wiggle.extractFrames(input.videoBytes, {
        startMs: input.startMs,
        durationMs: input.durationMs,
        frameCount: input.frameCount,
      })
      return yield* ingestWiggle({
        frames,
        caption: input.caption,
        fps: input.fps,
        format: input.format,
      })
    }).pipe(
      Effect.mapError((cause) => new IngestFailed({ op: "ingestWiggleFromVideo", cause })),
    )

  const ingestWiggleFrames = (input: {
    frames: ReadonlyArray<Uint8Array>
    /** Per-frame mime type. Defaults to image/png (extractFrames output). */
    frameMimeType?: string
    caption?: string
    fps?: number
    direction?: "forward" | "ping-pong"
    logo?: LogoPlacement
  }) =>
    Effect.gen(function* () {
      if (input.frames.length < 2) {
        return yield* Effect.fail(
          new IngestFailed({
            op: "ingestWiggleFrames",
            cause: new Error(`wiggle needs at least 2 frames; got ${input.frames.length}`),
          }),
        )
      }
      const mimeType = input.frameMimeType ?? "image/png"
      const placeholderDataUri = yield* placeholder.generate({ bytes: input.frames[0]! })

      // Brand each frame before storage so per-frame downloads also carry
      // attribution (no-op if INGEST_BRAND_TEXT unset).
      const branded = yield* brandFrames(input.frames)

      // Per-frame blobs (parallel) + mp4 encode (sequential ffmpeg) in
      // parallel via Effect.all. The mp4 is what social syndicators upload
      // since IG/X/bsky don't render per-frame JS replay.
      const [frameBlobs, mp4] = yield* Effect.all(
        [
          Effect.all(
            branded.map((bytes) => blobs.putBlob(bytes, mimeType)),
            { concurrency: "unbounded" },
          ),
          wiggle.generate(branded, { fps: input.fps ?? 15, format: "mp4" }),
        ],
        { concurrency: "unbounded" },
      )
      const mp4Blob = yield* blobs.putBlob(mp4.bytes, mp4.mimeType)

      const result = yield* repo.createRecord({
        collection: WIGGLE_COLLECTION,
        record: {
          $type: "com.awesumgram.feed.wiggle",
          text: input.caption ?? "",
          createdAt: new Date().toISOString(),
          frames: frameBlobs.map((b) => ({
            image: {
              $type: "blob",
              ref: { $link: b.cid.toString() },
              mimeType,
              size: b.size,
            },
          })),
          // The mp4 rendering of the wiggle, eagerly generated at ingest so
          // syndicators have something to upload to platforms that don't
          // support per-frame JS replay. The web client ignores this and
          // uses `frames` for autoplay-friendly playback.
          video: {
            $type: "blob",
            ref: { $link: mp4Blob.cid.toString() },
            mimeType: mp4.mimeType,
            size: mp4Blob.size,
          },
          playback: {
            fps: input.fps ?? 15,
            loop: true,
            direction: input.direction ?? "ping-pong",
          },
          placeholderDataUri,
          ...logoField(input.logo),
        },
      })

      return {
        uri: result.uri,
        rkey: result.rkey,
        frameCids: frameBlobs.map((b) => b.cid.toString()),
        videoCid: mp4Blob.cid.toString(),
        frameCount: frameBlobs.length,
        placeholderDataUri,
      }
    }).pipe(
      Effect.mapError((cause) => new IngestFailed({ op: "ingestWiggleFrames", cause })),
    )

  const ingestWiggleFramesFromVideo = (input: {
    videoBytes: Uint8Array
    startMs: number
    durationMs: number
    frameCount: number
    caption?: string
    fps?: number
    direction?: "forward" | "ping-pong"
  }) =>
    Effect.gen(function* () {
      const frames = yield* wiggle.extractFrames(input.videoBytes, {
        startMs: input.startMs,
        durationMs: input.durationMs,
        frameCount: input.frameCount,
      })
      return yield* ingestWiggleFrames({
        frames,
        caption: input.caption,
        fps: input.fps,
        direction: input.direction,
      })
    }).pipe(
      Effect.mapError(
        (cause) => new IngestFailed({ op: "ingestWiggleFramesFromVideo", cause }),
      ),
    )

  /**
   * Ingest a wigglegram that's already a single animated WebP (encoded
   * on-device via libwebp). One blob, one record — no per-frame storage,
   * no mp4 transcode. The web renders it as a single animated <img>.
   * Overlays are already baked into the frames; the logo stays metadata.
   */
  const ingestWiggleAnimated = (input: {
    bytes: Uint8Array
    mimeType?: string
    caption?: string
    fps?: number
    direction?: "forward" | "ping-pong"
    logo?: LogoPlacement
  }) =>
    Effect.gen(function* () {
      if (input.bytes.length === 0) {
        return yield* Effect.fail(
          new IngestFailed({
            op: "ingestWiggleAnimated",
            cause: new Error("webp bytes empty"),
          }),
        )
      }
      const mimeType = input.mimeType ?? "image/webp"
      // Placeholder from the (first frame of the) webp.
      const placeholderDataUri = yield* placeholder.generate({ bytes: input.bytes })
      const blobRef = yield* blobs.putBlob(input.bytes, mimeType)

      const result = yield* repo.createRecord({
        collection: WIGGLE_COLLECTION,
        record: {
          $type: "com.awesumgram.feed.wiggle",
          text: input.caption ?? "",
          createdAt: new Date().toISOString(),
          // Single animated WebP — the whole wiggle in one blob.
          image: {
            $type: "blob",
            ref: { $link: blobRef.cid.toString() },
            mimeType,
            size: blobRef.size,
          },
          playback: {
            fps: input.fps ?? 15,
            loop: true,
            direction: input.direction ?? "ping-pong",
          },
          placeholderDataUri,
          ...logoField(input.logo),
        },
      })

      return {
        uri: result.uri,
        rkey: result.rkey,
        blobCid: blobRef.cid,
        size: blobRef.size,
        mimeType,
        placeholderDataUri,
      }
    }).pipe(
      Effect.mapError((cause) => new IngestFailed({ op: "ingestWiggleAnimated", cause })),
    )

  return {
    ingestWiggle,
    ingestWiggleFromVideo,
    ingestWiggleFrames,
    ingestWiggleFramesFromVideo,
    ingestWiggleAnimated,
  } as const
})

export class WiggleIngest extends Context.Tag("@awesumgram/ingest/WiggleIngest")<
  WiggleIngest,
  Effect.Effect.Success<typeof make>
>() {
  static readonly Live = Layer.effect(this, make).pipe(
    Layer.provide(BlurPlaceholder.Live),
    Layer.provide(ImageBrander.Live),
  )
}
