import { Effect, Layer } from "effect"
import { SqlClient } from "@effect/sql"

const toBytes = (raw: unknown): Uint8Array =>
  raw instanceof Uint8Array ? raw : new Uint8Array(raw as ArrayBufferLike)
import { cidForRawBytes } from "@atproto/lex-data"
import { BlobReadFailed, BlobWriteFailed } from "../domain/error.js"
import { BlobStorage, type BlobStorageImpl } from "./storage.js"

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient

  yield* sql`CREATE TABLE IF NOT EXISTS blobs (
    cid TEXT PRIMARY KEY,
    bytes BLOB NOT NULL,
    mime_type TEXT NOT NULL,
    size INTEGER NOT NULL
  )`

  const impl: BlobStorageImpl = {
    putBlob: (bytes, mimeType) =>
      Effect.gen(function* () {
        const cid = yield* Effect.promise(() => cidForRawBytes(bytes))
        yield* sql`INSERT OR IGNORE INTO blobs (cid, bytes, mime_type, size) VALUES (${cid.toString()}, ${bytes}, ${mimeType}, ${bytes.length})`.pipe(
          Effect.mapError((cause) => new BlobWriteFailed({ cause })),
        )
        return { cid, size: bytes.length }
      }),

    getBlob: (cid) =>
      sql<{
        bytes: unknown
        mime_type: string
        size: number
      }>`SELECT bytes, mime_type, size FROM blobs WHERE cid = ${cid.toString()}`.pipe(
        Effect.map((rows) => {
          const row = rows[0]
          return row
            ? { bytes: toBytes(row.bytes), mimeType: row.mime_type, size: row.size }
            : null
        }),
        Effect.mapError((cause) => new BlobReadFailed({ cause })),
      ),

    hasBlob: (cid) =>
      sql`SELECT 1 FROM blobs WHERE cid = ${cid.toString()}`.pipe(
        Effect.map((rows) => rows.length > 0),
        Effect.mapError((cause) => new BlobReadFailed({ cause })),
      ),
  }

  return impl
})

/**
 * Sqlite-backed BlobStorage. Stores blob bytes inline in the same sqlite DB
 * used for the repo (composes against the same SqlClient). Fine for dev and
 * small scale; for production prefer an object-store adapter (S3, R2,
 * Vercel Blob).
 */
export class SqliteBlobStorage {
  static readonly Live = Layer.effect(BlobStorage, make)
}
