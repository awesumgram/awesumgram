import { Config, Layer } from "effect"
import { LibsqlClient } from "@effect/sql-libsql"
import { RepoStorage } from "../../repo/storage.js"

/**
 * Turso / libSQL client layer. Provides @effect/sql's SqlClient tag.
 */
export class TursoLibsql {
  static readonly Live = LibsqlClient.layerConfig({
    url: Config.string("TURSO_DATABASE_URL"),
    authToken: Config.redacted("TURSO_AUTH_TOKEN"),
  })
}

/**
 * Convenience: bundled RepoStorage backed by TursoLibsql.
 */
export class TursoRepoStorage {
  static readonly Live = RepoStorage.Live.pipe(Layer.provide(TursoLibsql.Live))
}
