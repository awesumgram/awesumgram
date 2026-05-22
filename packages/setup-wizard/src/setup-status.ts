/**
 * First-run setup status. The bootstrap config (identity, admin
 * password, signing secret, DB) must come from env on both platforms —
 * it's the chicken-and-egg base the rest builds on (you can't securely
 * write secrets before there's a password to authenticate). The wizard
 * reports which are present and guides the missing ones per platform.
 * Provider creds (Cloudflare, etc.) are configured later through the
 * admin app → encrypted config store.
 *
 * Self-contained (reads process.env), so it works under any server
 * runtime — we ship a Next component for the MVP, but the status logic
 * could back an Express/Hono handler just as well.
 */
export interface SetupItem {
  readonly key: string
  readonly label: string
  readonly present: boolean
  readonly note?: string
}

export interface SetupStatus {
  readonly platform: "vercel" | "local"
  readonly items: ReadonlyArray<SetupItem>
  readonly ready: boolean
}

const has = (key: string): boolean => Boolean(process.env[key])

export const setupStatus = (): SetupStatus => {
  const platform: "vercel" | "local" =
    process.env.VERCEL === "1" ? "vercel" : "local"

  const items: SetupItem[] = [
    { key: "PDS_OWNER_DID", label: "Owner DID", present: has("PDS_OWNER_DID") },
    {
      key: "PDS_OWNER_HANDLE",
      label: "Owner handle",
      present: has("PDS_OWNER_HANDLE"),
    },
    {
      key: "PDS_SERVICE_ENDPOINT",
      label: "Service endpoint (your public URL)",
      present: has("PDS_SERVICE_ENDPOINT"),
    },
    {
      key: "ADMIN_PASSWORD",
      label: "Admin password (used to pair the app)",
      present: has("ADMIN_PASSWORD"),
    },
    {
      key: "ADMIN_SESSION_SECRET",
      label: "Session signing secret (openssl rand -hex 32)",
      present: has("ADMIN_SESSION_SECRET"),
    },
    {
      key: "LIBSQL_URL",
      label:
        platform === "vercel"
          ? "Turso database URL"
          : "Database URL (e.g. file:./data/pds.db)",
      present: has("LIBSQL_URL"),
    },
  ]
  if (platform === "vercel") {
    items.push({
      key: "BLOB_READ_WRITE_TOKEN",
      label: "Vercel Blob token",
      present: has("BLOB_READ_WRITE_TOKEN"),
      note: "Vercel dashboard → Storage → Blob",
    })
  }
  return { platform, items, ready: items.every((i) => i.present) }
}
