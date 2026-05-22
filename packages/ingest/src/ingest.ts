import { Config, Context, Effect, Layer, Option, Schema } from "effect"
import { Nsid } from "@awesumgram/atproto-primitives/domain"
import { BlobStorage, Repo } from "@awesumgram/atproto-pds"
import { BlurPlaceholder, BrandingConfig, ImageBrander } from "@awesumgram/image"
import { IngestFailed } from "./domain/error.js"
import { logoField, type LogoPlacement } from "./logo.js"

const POST_COLLECTION = Schema.decodeSync(Nsid)("app.bsky.feed.post")

const make = Effect.gen(function* () {
  const repo = yield* Repo
  const blobs = yield* BlobStorage
  const brander = yield* ImageBrander
  const placeholder = yield* BlurPlaceholder
  const brandText = yield* Config.string("INGEST_BRAND_TEXT").pipe(Config.option)

  const ingestImage = (input: {
    bytes: Uint8Array
    mimeType: string
    caption?: string
    /** Animated-logo placement; persisted as metadata, rendered by the site. */
    logo?: LogoPlacement
  }) =>
    Effect.gen(function* () {
      // Placeholder from ORIGINAL bytes (sharper, smaller, no brand chrome).
      const placeholderDataUri = yield* placeholder.generate({ bytes: input.bytes })

      // Brand if configured.
      let bytes = input.bytes
      let mimeType = input.mimeType
      if (Option.isSome(brandText)) {
        const config = Schema.decodeSync(BrandingConfig)({ text: brandText.value })
        const branded = yield* brander.brand(
          { bytes: input.bytes, mimeType: input.mimeType },
          config,
        )
        bytes = branded.bytes
        mimeType = branded.mimeType
      }

      const blobRef = yield* blobs.putBlob(bytes, mimeType)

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
                  mimeType,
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
        mimeType,
        placeholderDataUri,
      }
    }).pipe(Effect.mapError((cause) => new IngestFailed({ op: "ingestImage", cause })))

  return { ingestImage } as const
})

export class Ingest extends Context.Tag("@awesumgram/ingest/Ingest")<
  Ingest,
  Effect.Effect.Success<typeof make>
>() {
  static readonly Live = Layer.effect(this, make).pipe(
    Layer.provide(ImageBrander.Live),
    Layer.provide(BlurPlaceholder.Live),
  )
}
