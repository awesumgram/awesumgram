import { Context, Effect, Layer, Schema } from "effect"
import { Nsid } from "@awesumgram/atproto-primitives/domain"
import { BlobStorage, Repo } from "@awesumgram/atproto-pds"
import { IngestFailed } from "./domain/error.js"
import { logoField, type LogoPlacement } from "./logo.js"

const POST_COLLECTION = Schema.decodeSync(Nsid)("app.bsky.feed.post")

const make = Effect.gen(function* () {
  const repo = yield* Repo
  const blobs = yield* BlobStorage

  const ingestVideo = (input: {
    bytes: Uint8Array
    mimeType: string
    caption?: string
    alt?: string
    /** Persisted so the site plays the clip muted (user chose to mute). */
    muted?: boolean
    /** Animated-logo placement; persisted as metadata, rendered by the site. */
    logo?: LogoPlacement
  }) =>
    Effect.gen(function* () {
      if (input.bytes.length === 0) {
        return yield* Effect.fail(
          new IngestFailed({ op: "ingestVideo", cause: new Error("video bytes empty") }),
        )
      }

      const blobRef = yield* blobs.putBlob(input.bytes, input.mimeType)

      const result = yield* repo.createRecord({
        collection: POST_COLLECTION,
        record: {
          $type: "app.bsky.feed.post",
          text: input.caption ?? "",
          createdAt: new Date().toISOString(),
          embed: {
            $type: "app.bsky.embed.video",
            alt: input.alt ?? input.caption ?? "",
            video: {
              $type: "blob",
              ref: { $link: blobRef.cid.toString() },
              mimeType: input.mimeType,
              size: blobRef.size,
            },
          },
          // Custom flag the awesumgram site honors (play muted).
          ...(input.muted ? { "com.awesumgram.muted": true } : {}),
          ...logoField(input.logo),
        },
      })

      return {
        uri: result.uri,
        rkey: result.rkey,
        blobCid: blobRef.cid,
        size: blobRef.size,
        mimeType: input.mimeType,
      }
    }).pipe(Effect.mapError((cause) => new IngestFailed({ op: "ingestVideo", cause })))

  return { ingestVideo } as const
})

export class VideoIngest extends Context.Tag("@awesumgram/ingest/VideoIngest")<
  VideoIngest,
  Effect.Effect.Success<typeof make>
>() {
  static readonly Live = Layer.effect(this, make)
}
