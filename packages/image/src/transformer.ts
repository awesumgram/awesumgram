import { Buffer } from "node:buffer"
import { Context, Effect, Layer } from "effect"
import sharp from "sharp"
import { ImageProcessFailed } from "./domain/error.js"

export type ImageFormat = "webp" | "jpeg" | "png" | "avif"

export interface TransformOptions {
  /** Max width in pixels. */
  readonly width?: number
  /** Max height in pixels. */
  readonly height?: number
  /** Resize fit strategy. Default "inside" (preserves aspect, never enlarges). */
  readonly fit?: "cover" | "contain" | "fill" | "inside" | "outside"
  /** Output format. Omit to preserve input format. */
  readonly format?: ImageFormat
  /** Quality (lossy formats only). Defaults per format: webp=80, jpeg=80, avif=60. */
  readonly quality?: number
}

export interface TransformedImage {
  readonly bytes: Uint8Array
  readonly mimeType: string
  readonly width: number
  readonly height: number
}

const make = Effect.gen(function* () {
  const transform = (input: Uint8Array, opts: TransformOptions) =>
    Effect.tryPromise({
      try: async () => {
        // `.rotate()` with no args reads the EXIF Orientation tag and
        // bakes the rotation into the pixels, then strips the tag.
        // iOS captures photos in the sensor's landscape orientation
        // plus an "Orientation: 6" (rotate 90° CW) tag — without this,
        // sharp resizes the un-rotated buffer and the web serves
        // sideways images. Must come BEFORE resize so width/height
        // apply to the upright image.
        let pipeline = sharp(Buffer.from(input)).rotate()
        if (opts.width != null || opts.height != null) {
          pipeline = pipeline.resize(opts.width, opts.height, {
            fit: opts.fit ?? "inside",
            withoutEnlargement: true,
          })
        }
        switch (opts.format) {
          case "webp":
            pipeline = pipeline.webp({ quality: opts.quality ?? 80 })
            break
          case "jpeg":
            pipeline = pipeline.jpeg({ quality: opts.quality ?? 80, mozjpeg: true })
            break
          case "avif":
            pipeline = pipeline.avif({ quality: opts.quality ?? 60 })
            break
          case "png":
            pipeline = pipeline.png()
            break
          // undefined → preserve input format
        }
        const out = await pipeline.toBuffer({ resolveWithObject: true })
        // sharp reports AVIF output as "heif"; prefer the requested format
        // name (browsers expect image/avif, not image/heif).
        const mimeType = opts.format ? `image/${opts.format}` : `image/${out.info.format}`
        return {
          bytes: new Uint8Array(out.data.buffer, out.data.byteOffset, out.data.byteLength),
          mimeType,
          width: out.info.width,
          height: out.info.height,
        }
      },
      catch: (cause) => new ImageProcessFailed({ op: "transform", cause }),
    })

  return { transform } as const
})

/**
 * Sharp-backed resize/reformat service. Used by the thumbnail HTTP handler
 * and any other context that needs derived image sizes (avatar variants,
 * Open Graph previews, etc.). Single canonical impl — sharp.
 */
export class ImageTransformer extends Context.Tag("@awesumgram/image/ImageTransformer")<
  ImageTransformer,
  Effect.Effect.Success<typeof make>
>() {
  static readonly Live = Layer.effect(this, make)
}
