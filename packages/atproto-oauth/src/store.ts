import { Context, Effect, Layer } from "effect"
import { SqlClient } from "@effect/sql"
import type {
  NodeSavedSession,
  NodeSavedSessionStore,
  NodeSavedState,
  NodeSavedStateStore,
} from "@atproto/oauth-client-node"

export interface OAuthStoresImpl {
  readonly stateStore: NodeSavedStateStore
  readonly sessionStore: NodeSavedSessionStore
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS oauth_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS oauth_session (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
] as const

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  for (const s of SCHEMA) yield* sql.unsafe(s)

  const stateStore: NodeSavedStateStore = {
    async get(key) {
      const rows = (await Effect.runPromise(
        sql<{ value: string }>`SELECT value FROM oauth_state WHERE key = ${key}`,
      )) as ReadonlyArray<{ value: string }>
      return rows[0] ? (JSON.parse(rows[0].value) as NodeSavedState) : undefined
    },
    async set(key, value) {
      await Effect.runPromise(
        sql`INSERT OR REPLACE INTO oauth_state (key, value, created_at) VALUES (${key}, ${JSON.stringify(value)}, ${Date.now()})`,
      )
    },
    async del(key) {
      await Effect.runPromise(sql`DELETE FROM oauth_state WHERE key = ${key}`)
    },
  }

  const sessionStore: NodeSavedSessionStore = {
    async get(key) {
      const rows = (await Effect.runPromise(
        sql<{ value: string }>`SELECT value FROM oauth_session WHERE key = ${key}`,
      )) as ReadonlyArray<{ value: string }>
      return rows[0] ? (JSON.parse(rows[0].value) as NodeSavedSession) : undefined
    },
    async set(key, value) {
      await Effect.runPromise(
        sql`INSERT OR REPLACE INTO oauth_session (key, value, updated_at) VALUES (${key}, ${JSON.stringify(value)}, ${Date.now()})`,
      )
    },
    async del(key) {
      await Effect.runPromise(sql`DELETE FROM oauth_session WHERE key = ${key}`)
    },
  }

  const impl: OAuthStoresImpl = { stateStore, sessionStore }
  return impl
})

/**
 * Libsql/sqlite-backed OAuth state + session stores. Same per-call bridge
 * pattern as EffectBlockstore — use a file URL or a real DB, NOT `:memory:`.
 */
export class OAuthStores extends Context.Tag("@awesumgram/atproto-oauth/OAuthStores")<
  OAuthStores,
  OAuthStoresImpl
>() {
  static readonly Live = Layer.effect(this, make)
}
