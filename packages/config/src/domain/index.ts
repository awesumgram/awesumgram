export * from "./error.js"

/**
 * A redacted view of a stored config entry, for the admin UI. Secret
 * values are never returned — the UI only learns that a secret *is set*,
 * never its plaintext.
 */
export interface ConfigEntryView {
  readonly key: string
  readonly secret: boolean
  /** Plaintext for non-secret entries; `null` for secrets (redacted). */
  readonly value: string | null
}
