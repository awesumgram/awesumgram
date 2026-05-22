import { Config, Effect, Layer, Option } from "effect"
import { LibsqlClient } from "@effect/sql-libsql"
import { RepoStorage } from "../../repo/storage.js"

/**
 * Universal libsql client layer. URL-driven so the same provider works for
 * local file storage (Next.js dev), in-memory (tests), and Turso (prod).
 *
 * Env:
 *   LIBSQL_URL          required — e.g. "file:pds.db", ":memory:",
 *                        "libsql://your-db.turso.io"
 *   LIBSQL_AUTH_TOKEN   optional — required by authenticated remotes
 *                        (Turso); omit for local/file URLs.
 *
 * The auth token is optional so this one provider covers both worlds with
 * no env friction locally — set it and you're talking to an authenticated
 * Turso database.
 *
 * **Caveat:** Do not use `:memory:` here when going through the Repo bridge.
 * libsql opens a fresh in-memory DB per connection, and the bridge runs
 * each storage op on its own runPromise / connection — different DBs,
 * schema not seen. Use a file URL (file:./pds.db) or LocalSqlite for
 * in-memory testing.
 */
export class Libsql {
  static readonly Live = Layer.unwrapEffect(
    Effect.gen(function* () {
      const url = yield* Config.string("LIBSQL_URL")
      const authToken = yield* Config.option(Config.redacted("LIBSQL_AUTH_TOKEN"))
      return LibsqlClient.layer({ url, authToken: Option.getOrUndefined(authToken) })
    }),
  )
}

/**
 * Convenience: bundled RepoStorage backed by Libsql. For Repo + BlobStorage
 * in one DB, compose them manually against a single Libsql.Live so they
 * share the same client.
 */
export class LibsqlRepoStorage {
  static readonly Live = RepoStorage.Live.pipe(Layer.provide(Libsql.Live))
}
