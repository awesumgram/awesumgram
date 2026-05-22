import { Buffer } from "node:buffer"
import { Config, Context, Effect, Layer, Redacted } from "effect"
import { put, head, BlobNotFoundError } from "@vercel/blob"
import { cidForRawBytes, type Cid } from "@atproto/lex-data"
import { BlobReadFailed, BlobWriteFailed } from "../../domain/error.js"
import { BlobStorage, type BlobStorageImpl } from "../../blob/storage.js"

const configMake = Effect.gen(function* () {
  const token = yield* Config.redacted("BLOB_READ_WRITE_TOKEN")
  return { token } as const
})

export class VercelBlobConfig extends Context.Tag(
  "@awesumgram/atproto-pds/provider/vercel/VercelBlobConfig",
)<VercelBlobConfig, Effect.Effect.Success<typeof configMake>>() {
  static readonly Live = Layer.effect(this, configMake)
}

const make = Effect.gen(function* () {
  const { token: tokenRedacted } = yield* VercelBlobConfig
  const token = Redacted.value(tokenRedacted)

  const impl: BlobStorageImpl = {
    putBlob: (bytes, mimeType) =>
      Effect.gen(function* () {
        const cid = yield* Effect.promise(() => cidForRawBytes(bytes))
        yield* Effect.tryPromise({
          try: () =>
            put(cid.toString(), Buffer.from(bytes), {
              access: "public",
              contentType: mimeType,
              token,
              addRandomSuffix: false,
              allowOverwrite: true,
            }),
          catch: (cause) => new BlobWriteFailed({ cause }),
        })
        return { cid, size: bytes.length }
      }),

    getBlob: (cid) =>
      Effect.tryPromise({
        try: async () => {
          try {
            const meta = await head(cid.toString(), { token })
            const res = await fetch(meta.downloadUrl)
            if (!res.ok) return null
            const buf = await res.arrayBuffer()
            return {
              bytes: new Uint8Array(buf),
              mimeType: meta.contentType,
              size: meta.size,
            }
          } catch (e) {
            if (e instanceof BlobNotFoundError) return null
            throw e
          }
        },
        catch: (cause) => new BlobReadFailed({ cause }),
      }),

    hasBlob: (cid) =>
      Effect.tryPromise({
        try: async () => {
          try {
            await head(cid.toString(), { token })
            return true
          } catch (e) {
            if (e instanceof BlobNotFoundError) return false
            throw e
          }
        },
        catch: (cause) => new BlobReadFailed({ cause }),
      }),
  }
  return impl
})

/**
 * Vercel Blob-backed BlobStorage. Stores blobs under the cid as pathname in a
 * Vercel Blob store. Requires BLOB_READ_WRITE_TOKEN.
 */
export class VercelBlobStorage {
  static readonly Live = Layer.effect(BlobStorage, make).pipe(
    Layer.provide(VercelBlobConfig.Live),
  )
}
