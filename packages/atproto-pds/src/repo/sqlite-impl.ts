import { SqlClient } from "@effect/sql"

// Different @effect/sql drivers return different runtime types for BLOB columns
// (bun:sqlite → Uint8Array, libsql → ArrayBuffer). Normalize to Uint8Array.
const toBytes = (raw: unknown): Uint8Array =>
  raw instanceof Uint8Array ? raw : new Uint8Array(raw as ArrayBufferLike)
import { Effect } from "effect"
import { parseCid, type Cid } from "@atproto/lex-data"
import { BlockMap, type CommitData } from "@atproto/repo"
import {
  BlockReadFailed,
  BlockWriteFailed,
  CommitApplyFailed,
  RootReadFailed,
  RootWriteFailed,
} from "../domain/error.js"
import type { RepoStorageImpl } from "./storage.js"

export const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient

  yield* sql`CREATE TABLE IF NOT EXISTS blocks (
    cid TEXT PRIMARY KEY,
    bytes BLOB NOT NULL,
    rev TEXT NOT NULL
  )`
  yield* sql`CREATE TABLE IF NOT EXISTS repo_root (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    cid TEXT NOT NULL,
    rev TEXT NOT NULL
  )`

  const impl: RepoStorageImpl = {
    getRoot: () =>
      sql<{ cid: string }>`SELECT cid FROM repo_root WHERE id = 1`.pipe(
        Effect.map((rows) => (rows[0] ? parseCid(rows[0].cid) : null)),
        Effect.mapError((cause) => new RootReadFailed({ cause })),
      ),

    getLatestCommit: () =>
      sql<{
        cid: string
        rev: string
      }>`SELECT cid, rev FROM repo_root WHERE id = 1`.pipe(
        Effect.map((rows) => {
          const r = rows[0]
          return r ? { cid: parseCid(r.cid), rev: r.rev } : null
        }),
        Effect.mapError((cause) => new RootReadFailed({ cause })),
      ),

    putBlock: (cid, bytes, rev) =>
      sql`INSERT OR REPLACE INTO blocks (cid, bytes, rev) VALUES (${cid.toString()}, ${bytes}, ${rev})`.pipe(
        Effect.asVoid,
        Effect.mapError((cause) => new BlockWriteFailed({ cause })),
      ),

    putMany: (blocks, rev) =>
      Effect.gen(function* () {
        for (const [cid, bytes] of blocks) {
          yield* sql`INSERT OR REPLACE INTO blocks (cid, bytes, rev) VALUES (${cid.toString()}, ${bytes}, ${rev})`
        }
      }).pipe(
        sql.withTransaction,
        Effect.mapError((cause) => new BlockWriteFailed({ cause })),
      ),

    updateRoot: (cid, rev) =>
      sql`INSERT OR REPLACE INTO repo_root (id, cid, rev) VALUES (1, ${cid.toString()}, ${rev})`.pipe(
        Effect.asVoid,
        Effect.mapError((cause) => new RootWriteFailed({ cause })),
      ),

    applyCommit: (commit: CommitData) =>
      Effect.gen(function* () {
        for (const [cid, bytes] of commit.newBlocks) {
          yield* sql`INSERT OR REPLACE INTO blocks (cid, bytes, rev) VALUES (${cid.toString()}, ${bytes}, ${commit.rev})`
        }
        for (const cid of commit.removedCids.toList()) {
          yield* sql`DELETE FROM blocks WHERE cid = ${cid.toString()}`
        }
        yield* sql`INSERT OR REPLACE INTO repo_root (id, cid, rev) VALUES (1, ${commit.cid.toString()}, ${commit.rev})`
      }).pipe(
        sql.withTransaction,
        Effect.mapError((cause) => new CommitApplyFailed({ cause })),
      ),

    getBytes: (cid) =>
      sql<{ bytes: unknown }>`SELECT bytes FROM blocks WHERE cid = ${cid.toString()}`.pipe(
        Effect.map((rows) => (rows[0]?.bytes != null ? toBytes(rows[0].bytes) : null)),
        Effect.mapError((cause) => new BlockReadFailed({ cause })),
      ),

    has: (cid) =>
      sql`SELECT 1 FROM blocks WHERE cid = ${cid.toString()}`.pipe(
        Effect.map((rows) => rows.length > 0),
        Effect.mapError((cause) => new BlockReadFailed({ cause })),
      ),

    getBlocks: (cids) =>
      Effect.gen(function* () {
        const blocks = new BlockMap()
        const missing: Cid[] = []
        if (cids.length === 0) return { blocks, missing }

        const cidStrs = cids.map((c) => c.toString())
        const rows = yield* sql<{
          cid: string
          bytes: unknown
        }>`SELECT cid, bytes FROM blocks WHERE cid IN ${sql.in(cidStrs)}`

        const found = new Map<string, Uint8Array>()
        for (const row of rows) {
          found.set(row.cid, toBytes(row.bytes))
        }

        for (const cid of cids) {
          const bytes = found.get(cid.toString())
          if (bytes) blocks.set(cid, bytes)
          else missing.push(cid)
        }

        return { blocks, missing }
      }).pipe(Effect.mapError((cause) => new BlockReadFailed({ cause }))),
  }

  return impl
})
