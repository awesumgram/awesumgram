import { Effect, type ManagedRuntime } from "effect"
import { parseCid } from "@atproto/lex-data"
import { ImageTransformer, type ImageFormat } from "@awesumgram/image"
import { BlobStorage } from "../../blob/storage.js"

const ALLOWED_FORMATS = new Set<ImageFormat>(["webp", "jpeg", "png", "avif"])

const parseFormat = (raw: string | null): ImageFormat | undefined =>
  raw && ALLOWED_FORMATS.has(raw as ImageFormat) ? (raw as ImageFormat) : undefined

const parsePositiveInt = (raw: string | null): number | undefined => {
  if (raw == null) return undefined
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : undefined
}

/**
 * Next.js Route Handler factory for `com.awesumgram.image.getThumb` —
 * sharp-backed image thumbnail / reformat over BlobStorage.
 *
 * URL: GET /xrpc/com.awesumgram.image.getThumb?cid=<cid>
 *        [&w=<px>] [&h=<px>] [&format=webp|jpeg|png|avif] [&q=<1-100>]
 *
 * 200: transformed image bytes with proper Content-Type + immutable cache.
 * 404: { error: "BlobNotFound" }
 * 400: { error: "InvalidRequest" }
 */
export const xrpcGetBlobThumbHandler =
  <R, E>(runtime: ManagedRuntime.ManagedRuntime<R | BlobStorage | ImageTransformer, E>) =>
  async (req: Request): Promise<Response> =>
    runtime.runPromise(
      Effect.gen(function* () {
        const url = new URL(req.url)
        const cidStr = url.searchParams.get("cid")
        if (!cidStr) {
          return Response.json(
            { error: "InvalidRequest", message: "missing cid" },
            { status: 400 },
          )
        }
        let cid
        try {
          cid = parseCid(cidStr)
        } catch {
          return Response.json(
            { error: "InvalidRequest", message: "malformed cid" },
            { status: 400 },
          )
        }
        const width = parsePositiveInt(url.searchParams.get("w"))
        const height = parsePositiveInt(url.searchParams.get("h"))
        const format = parseFormat(url.searchParams.get("format"))
        const quality = parsePositiveInt(url.searchParams.get("q"))

        const blobs = yield* BlobStorage
        const blob = yield* blobs.getBlob(cid)
        if (blob === null) {
          return Response.json(
            { error: "BlobNotFound", message: `blob ${cidStr} not found` },
            { status: 404 },
          )
        }

        const transformer = yield* ImageTransformer
        const out = yield* transformer.transform(blob.bytes, {
          width,
          height,
          format,
          quality,
        })
        const ab = out.bytes.buffer.slice(
          out.bytes.byteOffset,
          out.bytes.byteOffset + out.bytes.byteLength,
        ) as ArrayBuffer
        return new Response(ab, {
          status: 200,
          headers: {
            "Content-Type": out.mimeType,
            "Content-Length": String(out.bytes.byteLength),
            "Cache-Control": "public, max-age=31536000, immutable",
            "Vary": "Accept",
          },
        })
      }).pipe(
        Effect.catchAll((cause) =>
          Effect.succeed(
            Response.json(
              { error: "InternalServerError", message: String(cause) },
              { status: 500 },
            ),
          ),
        ),
      ),
    )
