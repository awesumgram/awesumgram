import { Context, Effect, Layer } from "effect"
import { SqlClient } from "@effect/sql"
import { SecretCipher } from "./cipher.js"
import { ConfigReadFailed, ConfigWriteFailed, type ConfigError } from "./domain/error.js"
import type { ConfigEntryView } from "./domain/index.js"

export interface ConfigStoreImpl {
  /** Decrypted value for `key`, or null if unset. */
  readonly get: (key: string) => Effect.Effect<string | null, ConfigError>
  /** Upsert `key`. Secret values are encrypted at rest. */
  readonly set: (
    key: string,
    value: string,
    opts?: { readonly secret?: boolean },
  ) => Effect.Effect<void, ConfigError>
  readonly remove: (key: string) => Effect.Effect<void, ConfigError>
  /** Redacted listing (secret values omitted) for the admin UI. */
  readonly entries: (
    prefix?: string,
  ) => Effect.Effect<ReadonlyArray<ConfigEntryView>, ConfigError>
}

interface ConfigRow {
  readonly key: string
  readonly value: string
  readonly secret: number
}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  const cipher = yield* SecretCipher

  yield* sql`CREATE TABLE IF NOT EXISTS config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    secret INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`

  const impl: ConfigStoreImpl = {
    get: (key) =>
      Effect.gen(function* () {
        const rows = yield* sql<
          Pick<ConfigRow, "value" | "secret">
        >`SELECT value, secret FROM config WHERE key = ${key}`.pipe(
          Effect.mapError((cause) => new ConfigReadFailed({ cause })),
        )
        const row = rows[0]
        if (!row) return null
        return row.secret === 1 ? yield* cipher.decrypt(row.value) : row.value
      }),

    set: (key, value, opts) =>
      Effect.gen(function* () {
        const secret = opts?.secret ?? false
        const stored = secret ? yield* cipher.encrypt(value) : value
        yield* sql`INSERT INTO config (key, value, secret, updated_at)
          VALUES (${key}, ${stored}, ${secret ? 1 : 0}, ${Date.now()})
          ON CONFLICT(key) DO UPDATE SET
            value = excluded.value,
            secret = excluded.secret,
            updated_at = excluded.updated_at`.pipe(
          Effect.mapError((cause) => new ConfigWriteFailed({ cause })),
        )
      }),

    remove: (key) =>
      sql`DELETE FROM config WHERE key = ${key}`.pipe(
        Effect.asVoid,
        Effect.mapError((cause) => new ConfigWriteFailed({ cause })),
      ),

    entries: (prefix) =>
      Effect.gen(function* () {
        const rows = yield* (
          prefix
            ? sql<ConfigRow>`SELECT key, value, secret FROM config WHERE key LIKE ${`${prefix}%`} ORDER BY key`
            : sql<ConfigRow>`SELECT key, value, secret FROM config ORDER BY key`
        ).pipe(Effect.mapError((cause) => new ConfigReadFailed({ cause })))
        return rows.map((r) => ({
          key: r.key,
          secret: r.secret === 1,
          value: r.secret === 1 ? null : r.value,
        }))
      }),
  }

  return impl
})

/**
 * Encrypted key/value config store, SQL-backed (composes against the
 * same SqlClient as the repo/blob stores). Secret values are encrypted
 * via {@link SecretCipher} before they touch the DB and redacted on
 * listing. Single canonical impl — `.Live` lives on the Tag.
 */
export class ConfigStore extends Context.Tag("@awesumgram/config/ConfigStore")<
  ConfigStore,
  ConfigStoreImpl
>() {
  static readonly Live = Layer.effect(this, make)
}
