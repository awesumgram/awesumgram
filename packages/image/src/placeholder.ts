import { Buffer } from "node:buffer"
import { Context, Effect, Layer } from "effect"
import sharp from "sharp"
import { ImageProcessFailed } from "./domain/error.js"

export interface PlaceholderOptions {
  /** Longest edge of the placeholder in pixels. Default 16. */
  readonly maxSize?: number
  /** Blur sigma applied after downscaling. Default 1.5. */
  readonly blur?: number
  /** Output format: "webp" (smaller) or "png" (more compatible). Default webp. */
  readonly format?: "webp" | "png"
}

const make = Effect.gen(function* () {
  const generate = (
    input: { bytes: Uint8Array },
    opts: PlaceholderOptions = {},
  ) =>
    Effect.tryPromise({
      try: async () => {
        const maxSize = opts.maxSize ?? 16
        const blur = opts.blur ?? 1.5
        const format = opts.format ?? "webp"

        let pipeline = sharp(Buffer.from(input.bytes))
          .rotate()
          .resize(maxSize, maxSize, { fit: "inside" })
        pipeline = blur > 0 ? pipeline.blur(blur) : pipeline
        pipeline = format === "webp" ? pipeline.webp({ quality: 60 }) : pipeline.png()

        const data = await pipeline.toBuffer()
        return `data:image/${format};base64,${data.toString("base64")}`
      },
      catch: (cause) => new ImageProcessFailed({ op: "placeholder", cause }),
    })

  return { generate } as const
})

/**
 * Generates a tiny blurred preview (as a `data:image/...;base64,...` URI) for
 * UI fluidity — show this while the real image (or wiggle) is loading.
 * Pairs with the `placeholderDataUri` field on media-bearing record schemas.
 */
export class BlurPlaceholder extends Context.Tag("@awesumgram/image/BlurPlaceholder")<
  BlurPlaceholder,
  Effect.Effect.Success<typeof make>
>() {
  static readonly Live = Layer.effect(this, make)
}
