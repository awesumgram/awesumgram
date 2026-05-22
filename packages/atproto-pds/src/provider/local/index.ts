import * as fs from "node:fs/promises"
import * as path from "node:path"
import { Config, Context, Effect, Layer } from "effect"
import { SqliteClient } from "@effect/sql-sqlite-bun"
import { cidForRawBytes, type Cid } from "@atproto/lex-data"
import { BlobReadFailed, BlobWriteFailed } from "../../domain/error.js"
import { BlobStorage, type BlobStorageImpl } from "../../blob/storage.js"
import { RepoStorage } from "../../repo/storage.js"

/**
 * Local SQLite client layer (bun:sqlite). Provides @effect/sql's SqlClient tag
 * so any sqlite-backed storage impl can compose with it.
 */
export class LocalSqlite {
  static readonly Live = SqliteClient.layerConfig({
    filename: Config.string("LOCAL_PDS_DB_PATH").pipe(Config.withDefault(":memory:")),
  })
}

/**
 * Convenience: bundled RepoStorage backed by LocalSqlite. Use when you only
 * need the repo. For Repo + BlobStorage in one DB, compose them manually
 * against a single LocalSqlite.Live so they share the same sqlite handle.
 */
export class LocalRepoStorage {
  static readonly Live = RepoStorage.Live.pipe(Layer.provide(LocalSqlite.Live))
}

const blobConfigMake = Effect.gen(function* () {
  const root = yield* Config.string("LOCAL_BLOB_ROOT").pipe(
    Config.withDefault("/tmp/awesumgram/blobs"),
  )
  return { root } as const
})

export class LocalBlobConfig extends Context.Tag(
  "@awesumgram/atproto-pds/provider/local/LocalBlobConfig",
)<LocalBlobConfig, Effect.Effect.Success<typeof blobConfigMake>>() {
  static readonly Live = Layer.effect(this, blobConfigMake)
}

const isEnoent = (e: unknown): boolean =>
  typeof e === "object" && e !== null && (e as { code?: string }).code === "ENOENT"

const blobMake = Effect.gen(function* () {
  const config = yield* LocalBlobConfig
  yield* Effect.promise(() => fs.mkdir(config.root, { recursive: true }))

  const blobPath = (cid: Cid): string => path.join(config.root, cid.toString())
  const metaPath = (cid: Cid): string => path.join(config.root, `${cid.toString()}.meta.json`)

  const impl: BlobStorageImpl = {
    putBlob: (bytes, mimeType) =>
      Effect.gen(function* () {
        const cid = yield* Effect.promise(() => cidForRawBytes(bytes))
        yield* Effect.tryPromise({
          try: async () => {
            await fs.writeFile(blobPath(cid), bytes)
            await fs.writeFile(
              metaPath(cid),
              JSON.stringify({ mimeType, size: bytes.length }),
            )
          },
          catch: (cause) => new BlobWriteFailed({ cause }),
        })
        return { cid, size: bytes.length }
      }),

    getBlob: (cid) =>
      Effect.tryPromise({
        try: async () => {
          try {
            const [bytes, metaRaw] = await Promise.all([
              fs.readFile(blobPath(cid)),
              fs.readFile(metaPath(cid), "utf-8"),
            ])
            const meta = JSON.parse(metaRaw) as { mimeType: string; size: number }
            return {
              bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
              mimeType: meta.mimeType,
              size: meta.size,
            }
          } catch (e) {
            if (isEnoent(e)) return null
            throw e
          }
        },
        catch: (cause) => new BlobReadFailed({ cause }),
      }),

    hasBlob: (cid) =>
      Effect.tryPromise({
        try: async () => {
          try {
            await fs.access(blobPath(cid))
            return true
          } catch (e) {
            if (isEnoent(e)) return false
            throw e
          }
        },
        catch: (cause) => new BlobReadFailed({ cause }),
      }),
  }
  return impl
})

/**
 * Filesystem-backed BlobStorage. Stores blob bytes + sidecar .meta.json at
 * `<LOCAL_BLOB_ROOT>/<cid>` (default `/tmp/awesumgram/blobs`). Good for dev,
 * self-hosters, and any environment with persistent local disk.
 */
export class LocalBlobStorage {
  static readonly Live = Layer.effect(BlobStorage, blobMake).pipe(
    Layer.provide(LocalBlobConfig.Live),
  )
}
