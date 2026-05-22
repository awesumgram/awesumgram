/**
 * The wizard's whole job is to collect a flat map of environment
 * variables and persist them per platform. Everything the framework
 * needs — identity, secrets, database, syndication providers — is read
 * from env elsewhere in the codebase, so env is the single uniform sink:
 * on local we write `.env`, on Vercel we push via the SDK. This module
 * is the catalog that drives the UI generically (no provider hard-coded
 * in the components) and tells the persistence layer which keys exist.
 *
 * Plain data, no React — imported by both the client UI and the server
 * actions.
 */

export type FieldKind =
  | "text"
  | "url"
  | "password"
  | "secret"
  | "vercel-token"

export interface FieldSpec {
  readonly key: string
  readonly label: string
  readonly kind: FieldKind
  readonly placeholder?: string
  readonly help?: string
  readonly optional?: boolean
  /** Only relevant on this platform (e.g. Vercel Blob token). */
  readonly platform?: "vercel" | "local"
}

/**
 * A linkable provider — a card the user can opt into. `fields` are the
 * env vars it needs; `gate` is the key whose presence flips the provider
 * "on" everywhere else in the app (mirrors syndicate.ts gates).
 */
export interface ProviderSpec {
  readonly id: string
  readonly name: string
  readonly blurb: string
  readonly icon: string
  readonly gate: string
  readonly fields: ReadonlyArray<FieldSpec>
  readonly docsUrl?: string
}

export const IDENTITY_FIELDS: ReadonlyArray<FieldSpec> = [
  {
    key: "PDS_OWNER_HANDLE",
    label: "Your handle",
    kind: "text",
    placeholder: "alice.example.com",
    help: "How people @ you. Usually your domain.",
  },
  {
    key: "PDS_SERVICE_ENDPOINT",
    label: "Your site address",
    kind: "url",
    placeholder: "https://example.com",
    help: "The public URL where this is hosted.",
  },
]

export const DATABASE_FIELDS: ReadonlyArray<FieldSpec> = [
  {
    key: "LIBSQL_URL",
    label: "Database",
    kind: "text",
    placeholder: "file:./data/pds.db",
    help: "Local: a file path is perfect. Hosted: your Turso libsql:// URL.",
  },
  {
    key: "LIBSQL_AUTH_TOKEN",
    label: "Database auth token",
    kind: "secret",
    optional: true,
    help: "Turso only — your database's auth token. Leave blank for a local file.",
  },
  // Note: BLOB_READ_WRITE_TOKEN is intentionally NOT a manual field. On
  // Vercel it's injected automatically when you connect a Blob store, so
  // the wizard just guides you to connect one (see the database step) and
  // reports its presence via setupStatus.
]

/** did:web derived from the site address — saves the user from knowing what a DID is. */
export const deriveDid = (serviceEndpoint: string): string => {
  try {
    const host = new URL(serviceEndpoint).host
    return host ? `did:web:${host}` : ""
  } catch {
    return ""
  }
}

export const PROVIDERS: ReadonlyArray<ProviderSpec> = [
  {
    id: "bluesky",
    name: "Bluesky",
    blurb: "Cross-post to your Bluesky account.",
    icon: "🦋",
    gate: "BSKY_SYNDICATE_HANDLE",
    docsUrl: "https://bsky.app/settings/app-passwords",
    fields: [
      { key: "BSKY_SYNDICATE_HANDLE", label: "Handle", kind: "text", placeholder: "you.bsky.social" },
      { key: "BSKY_SYNDICATE_PASSWORD", label: "App password", kind: "secret", help: "Settings → App Passwords (not your real password)." },
      { key: "BSKY_SYNDICATE_PDS_URL", label: "PDS URL", kind: "url", placeholder: "https://bsky.social", optional: true },
    ],
  },
  {
    id: "x",
    name: "X",
    blurb: "Cross-post to X / Twitter.",
    icon: "𝕏",
    gate: "X_CONSUMER_KEY",
    docsUrl: "https://developer.x.com/en/portal/dashboard",
    fields: [
      { key: "X_HANDLE", label: "Handle", kind: "text", placeholder: "@you" },
      { key: "X_CONSUMER_KEY", label: "API key", kind: "secret" },
      { key: "X_CONSUMER_SECRET", label: "API secret", kind: "secret" },
      { key: "X_ACCESS_TOKEN", label: "Access token", kind: "secret" },
      { key: "X_ACCESS_TOKEN_SECRET", label: "Access token secret", kind: "secret" },
    ],
  },
  {
    id: "instagram",
    name: "Instagram",
    blurb: "Cross-post to your IG feed & stories.",
    icon: "📸",
    gate: "INSTAGRAM_USER_ID",
    docsUrl: "https://developers.facebook.com/docs/instagram-platform",
    fields: [
      { key: "INSTAGRAM_USER_ID", label: "IG user id", kind: "text" },
      { key: "INSTAGRAM_ACCESS_TOKEN", label: "Access token", kind: "secret" },
    ],
  },
  {
    id: "cloudflare",
    name: "Cloudflare Stream",
    blurb: "Powers live streaming (coming soon).",
    icon: "☁️",
    gate: "CLOUDFLARE_API_TOKEN",
    docsUrl: "https://dash.cloudflare.com/profile/api-tokens",
    fields: [
      { key: "CLOUDFLARE_ACCOUNT_ID", label: "Account id", kind: "text" },
      { key: "CLOUDFLARE_API_TOKEN", label: "API token", kind: "secret", help: "Needs Stream read+write." },
    ],
  },
]

/** Every key the wizard knows how to write — used to filter before persisting. */
export const ALL_KNOWN_KEYS: ReadonlySet<string> = new Set([
  "PDS_OWNER_HANDLE",
  "PDS_SERVICE_ENDPOINT",
  "PDS_OWNER_DID",
  "PDS_PRIVATE_KEY",
  "ADMIN_PASSWORD",
  "ADMIN_SESSION_SECRET",
  "CONFIG_SECRET_KEY",
  ...DATABASE_FIELDS.map((f) => f.key),
  ...PROVIDERS.flatMap((p) => p.fields.map((f) => f.key)),
])
