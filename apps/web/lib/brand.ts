import { Effect, Schema } from "effect"
import { Nsid, Rkey } from "@awesumgram/atproto-primitives/domain"
import { BlobStorage, Repo } from "@awesumgram/atproto-pds"
import { imageDimensions, type LogoArt, type LogoFilter } from "@awesumgram/image"
import { runtime } from "./pds"

/**
 * Per-deployment brand config. The logo is user-uploaded (not hardcoded),
 * stored as a PDS blob and referenced by a singleton com.awesumgram.brand
 * record (rkey "self"). Intrinsic dimensions are stored as integers
 * (width/height) rather than a float aspect — the AT Data Model forbids
 * non-integer numbers.
 */
const BRAND_COLLECTION = Schema.decodeSync(Nsid)("com.awesumgram.brand")
const BRAND_RKEY = Schema.decodeSync(Rkey)("self")

const publicBase = (): string =>
  (process.env.OAUTH_PUBLIC_URL ?? process.env.PDS_SERVICE_ENDPOINT ?? "").replace(
    /\/$/,
    "",
  )

interface BrandRecord {
  readonly logo?: { readonly ref?: { readonly $link?: string }; readonly mimeType?: string }
  readonly width?: number
  readonly height?: number
  readonly filter?: string
}

/** Lightweight brand reference (no bytes) — for building a fetch URL. */
export interface BrandRef {
  readonly cid: string
  readonly mimeType: string
  readonly aspect: number
  readonly filter: LogoFilter
}

const toFilter = (v: unknown): LogoFilter => (v === "none" ? "none" : "wobble")

/** Read the brand record (no blob fetch). null if unconfigured. */
export const getBrandRef = async (): Promise<BrandRef | null> => {
  const rec = await runtime
    .runPromise(
      Effect.gen(function* () {
        const repo = yield* Repo
        return (yield* repo.getRecord({
          collection: BRAND_COLLECTION,
          rkey: BRAND_RKEY,
        })) as BrandRecord | null
      }),
    )
    .catch(() => null)
  const cid = rec?.logo?.ref?.$link
  if (!cid) return null
  const w = typeof rec?.width === "number" && rec.width > 0 ? rec.width : 1
  const h = typeof rec?.height === "number" && rec.height > 0 ? rec.height : 1
  return {
    cid,
    mimeType: rec?.logo?.mimeType ?? "image/png",
    aspect: h / w,
    filter: toFilter(rec?.filter),
  }
}

/** Public getBlob URL for a cid (used to fetch the brand logo art). */
export const blobUrlFor = (cid: string): string =>
  `${publicBase()}/xrpc/com.atproto.sync.getBlob?cid=${encodeURIComponent(cid)}`

/** Load the full brand logo art (bytes + aspect + filter). null if unset. */
export const getBrandLogo = async (): Promise<LogoArt | null> => {
  const ref = await getBrandRef()
  if (!ref) return null
  const res = await fetch(blobUrlFor(ref.cid)).catch(() => null)
  if (!res || !res.ok) return null
  const bytes = new Uint8Array(await res.arrayBuffer())
  return { bytes, mimeType: ref.mimeType, aspect: ref.aspect, filter: ref.filter }
}

/**
 * Store an uploaded logo: derive its intrinsic dimensions, put the bytes
 * as a blob, and upsert the brand record. Clears the cache.
 */
export const setBrandLogo = async (
  bytes: Uint8Array,
  mimeType: string,
  filter: LogoFilter = "wobble",
): Promise<void> => {
  const { width, height } = await imageDimensions(bytes)
  await runtime.runPromise(
    Effect.gen(function* () {
      const blobs = yield* BlobStorage
      const repo = yield* Repo
      const blob = yield* blobs.putBlob(bytes, mimeType)
      yield* repo.putRecord({
        collection: BRAND_COLLECTION,
        rkey: BRAND_RKEY,
        record: {
          $type: "com.awesumgram.brand",
          logo: {
            $type: "blob",
            ref: { $link: blob.cid.toString() },
            mimeType,
            size: blob.size,
          },
          width: Math.round(width),
          height: Math.round(height),
          filter,
          updatedAt: new Date().toISOString(),
        },
      })
    }),
  )
}
