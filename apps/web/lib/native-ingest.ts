import { Cause, Effect, Exit } from "effect"
import { parseLogoPlacement, type LogoPlacement } from "@awesumgram/ingest"
import { parseProviderIds, syndicateOne, type ProviderId } from "./syndicate"
import { runtime } from "./pds"

const publicBase = (): string =>
  process.env.OAUTH_PUBLIC_URL ?? process.env.PDS_SERVICE_ENDPOINT ?? ""

/**
 * After a native ingest action lands a record, fire-and-forget syndicate
 * to every selected provider. Errors are logged but never block the
 * post — the record already exists; partial syndication is fine.
 */
export const fanOutSyndication = async (
  providers: ReadonlyArray<ProviderId>,
  collection: string,
  rkey: string,
): Promise<void> => {
  if (providers.length === 0) return
  await Promise.all(
    providers.map(async (id) => {
      // runPromiseExit so we can pretty-print the FULL cause — a bare
      // runPromise rejection stringifies tagged errors to the useless
      // "An error has occurred", hiding the reason (e.g. X's HTTP body).
      const exit = await runtime.runPromiseExit(
        syndicateOne(id, collection, rkey),
      )
      if (Exit.isFailure(exit)) {
        console.error(
          `[native-ingest syndicate ${id}] ${collection}/${rkey}:\n${Cause.pretty(
            exit.cause,
          )}`,
        )
      }
    }),
  )
}

export interface RetryResult {
  readonly provider: ProviderId
  readonly ok: boolean
  /** Remote post URL on success. */
  readonly url?: string
  /** Failure reason on error (trimmed). */
  readonly error?: string
}

/**
 * Re-run syndication for an existing record to the given providers, and
 * return a per-provider result so the app can show what worked / why it
 * didn't. The record's already in the repo, so this re-uploads media to
 * the remote platform only — no re-post.
 */
export const retrySyndication = async (
  providers: ReadonlyArray<ProviderId>,
  collection: string,
  rkey: string,
): Promise<ReadonlyArray<RetryResult>> =>
  Promise.all(
    providers.map(async (id): Promise<RetryResult> => {
      const exit = await runtime.runPromiseExit(syndicateOne(id, collection, rkey))
      if (Exit.isSuccess(exit)) return { provider: id, ok: true, url: exit.value }
      const reason = Cause.pretty(exit.cause)
      console.error(`[syndicate.retry ${id}] ${collection}/${rkey}:\n${reason}`)
      return { provider: id, ok: false, error: reason.slice(0, 300) }
    }),
  )

/**
 * Pull selected provider ids off a FormData (multipart form), normalising
 * via parseProviderIds to reject anything we don't recognise.
 */
export const providersFromForm = (formData: FormData): ProviderId[] =>
  parseProviderIds(formData.getAll("providers"))

/**
 * Pull the optional `logo` field (a JSON string from the app) off a
 * FormData and validate it. Malformed blobs are dropped, never thrown —
 * a bad logo placement must not fail the post.
 */
export const logoFromForm = (formData: FormData): LogoPlacement | undefined =>
  parseLogoPlacement(formData.get("logo"))

/**
 * Convert a File from FormData into the Uint8Array shape the ingest
 * services expect.
 */
export const fileBytes = async (file: File): Promise<Uint8Array> =>
  new Uint8Array(await file.arrayBuffer())

/**
 * Build the response shape the native client expects from any ingest
 * endpoint: at-uri + rkey + a public URL of the post.
 */
export const ingestResponse = (
  collection: string,
  rkey: string,
): { uri: string; rkey: string; url: string } => {
  const base = publicBase().replace(/\/$/, "")
  return {
    uri: `at://owner/${collection}/${rkey}`,
    rkey,
    url: `${base}/p/${collection}/${rkey}`,
  }
}

export { Effect }
