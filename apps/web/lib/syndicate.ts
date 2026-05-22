import { Effect, Option, Schema } from "effect"
import { Nsid, Rkey } from "@awesumgram/atproto-primitives/domain"
import { OwnerAccount } from "@awesumgram/atproto-identity"
import { Repo } from "@awesumgram/atproto-pds"
import {
  CanonicalUrl,
  type LogoPlacement,
  MediaAttachment,
  PostId,
  SyndicatablePost,
} from "@awesumgram/syndication/domain"
import { blobUrlFor, type BrandRef, getBrandRef } from "./brand"
import { BlueskySyndicator } from "@awesumgram/syndication/provider/bluesky"
import { InstagramSyndicator } from "@awesumgram/syndication/provider/instagram"
import { XSyndicator } from "@awesumgram/syndication/provider/x"

/**
 * Canonical list of syndication targets. Adding a new provider:
 *   1) export its Tag + Live from @awesumgram/syndication
 *   2) wire it into lib/pds.ts (conditional layer)
 *   3) add an entry here with the env-var gate + dispatch
 *   4) admin UI + auto-syndicate pick it up automatically
 */
export type ProviderId =
  | "bluesky"
  | "x"
  | "instagram"
  | "instagram-story"

export interface ProviderMeta {
  readonly id: ProviderId
  readonly label: string
  readonly enabled: boolean
}

export const PROVIDERS: ReadonlyArray<ProviderMeta> = [
  {
    id: "bluesky",
    label: "bluesky",
    enabled: Boolean(process.env.BSKY_SYNDICATE_HANDLE),
  },
  { id: "x", label: "x", enabled: Boolean(process.env.X_CONSUMER_KEY) },
  {
    id: "instagram",
    label: "ig feed",
    enabled: Boolean(process.env.INSTAGRAM_USER_ID),
  },
  {
    id: "instagram-story",
    label: "ig story",
    enabled: Boolean(process.env.INSTAGRAM_USER_ID),
  },
]

export const enabledProviders = (): ReadonlyArray<ProviderMeta> =>
  PROVIDERS.filter((p) => p.enabled)

const RECEIPT_COLLECTION = Schema.decodeSync(Nsid)("com.awesumgram.syndication.receipt")

const extractMedia = (
  record: Record<string, unknown>,
  publicUrl: string,
): ReadonlyArray<MediaAttachment> => {
  const base = publicUrl.replace(/\/$/, "")
  const blobUrl = (cid?: string) =>
    cid ? `${base}/xrpc/com.atproto.sync.getBlob?cid=${cid}` : undefined

  const embed = record.embed as
    | {
        $type?: string
        images?: Array<{
          alt?: string
          image?: { ref?: { $link?: string }; mimeType?: string }
        }>
        video?: { ref?: { $link?: string }; mimeType?: string }
        alt?: string
      }
    | undefined

  if (embed?.$type === "app.bsky.embed.images" && embed.images) {
    return embed.images
      .map((img) => {
        const url = blobUrl(img.image?.ref?.$link)
        if (!url) return null
        return new MediaAttachment({
          url,
          mimeType: img.image?.mimeType ?? "image/jpeg",
          alt: img.alt,
        })
      })
      .filter((m): m is MediaAttachment => m != null)
  }
  if (embed?.$type === "app.bsky.embed.video" && embed.video) {
    const url = blobUrl(embed.video.ref?.$link)
    if (url) {
      return [
        new MediaAttachment({
          url,
          mimeType: embed.video.mimeType ?? "video/mp4",
          alt: embed.alt,
        }),
      ]
    }
  }
  // Animated-webp wiggles store the whole animation under a top-level
  // `image` blob (single file, no embed). X accepts animated webp, so
  // send it as-is.
  const image = record.image as
    | { ref?: { $link?: string }; mimeType?: string }
    | undefined
  if (image?.ref?.$link) {
    const url = blobUrl(image.ref.$link)
    if (url) {
      return [
        new MediaAttachment({ url, mimeType: image.mimeType ?? "image/webp" }),
      ]
    }
  }
  // Legacy wiggle records prefer the eagerly-generated mp4 (syndicators
  // upload video). Fall back to the first frame only if mp4 isn't there.
  const video = record.video as
    | { ref?: { $link?: string }; mimeType?: string }
    | undefined
  if (video?.ref?.$link) {
    const url = blobUrl(video.ref.$link)
    if (url) {
      return [
        new MediaAttachment({ url, mimeType: video.mimeType ?? "video/mp4" }),
      ]
    }
  }
  const frames = record.frames as
    | Array<{ image?: { ref?: { $link?: string }; mimeType?: string } }>
    | undefined
  if (Array.isArray(frames) && frames.length > 0) {
    const first = frames[0]
    const url = blobUrl(first?.image?.ref?.$link)
    if (url) {
      return [
        new MediaAttachment({
          url,
          mimeType: first?.image?.mimeType ?? "image/png",
        }),
      ]
    }
  }
  return []
}

// iPhone logical width — legacy logo records stored `size` in device px;
// dividing by this approximates the device-independent width fraction.
// New records carry `widthFrac` directly and skip this.
const REFERENCE_DEVICE_WIDTH = 393

/**
 * Parse the record's `com.awesumgram.logo` placement (stored as a JSON
 * string) into the normalised shape the baker wants. Prefer the explicit
 * `widthFrac`; fall back to deriving it from the legacy device-px `size`.
 */
const logoPlacementFromRecord = (
  record: Record<string, unknown>,
): LogoPlacement | undefined => {
  const raw = record["com.awesumgram.logo"]
  if (typeof raw !== "string") return undefined
  let p: Record<string, unknown>
  try {
    p = JSON.parse(raw) as Record<string, unknown>
  } catch {
    return undefined
  }
  if (typeof p !== "object" || p === null) return undefined
  const num = (v: unknown): number | undefined =>
    typeof v === "number" && Number.isFinite(v) ? v : undefined
  const x = num(p.x)
  const y = num(p.y)
  if (x === undefined || y === undefined) return undefined
  const widthFrac =
    num(p.widthFrac) ??
    (num(p.size) !== undefined ? num(p.size)! / REFERENCE_DEVICE_WIDTH : 0.3)
  return { x, y, widthFrac, scale: num(p.scale) ?? 1, rotation: num(p.rotation) ?? 0 }
}

const buildPost = (
  record: unknown,
  collection: string,
  rkey: string,
  publicUrl: string,
  brandRef: BrandRef | null,
) => {
  const r = record as { text?: string; createdAt?: string }
  const base = publicUrl.replace(/\/$/, "")
  const canonical = `${base}/p/${collection}/${rkey}`
  // Bake only when the post carries a logo placement AND the deployment
  // has a brand logo configured.
  const placement = logoPlacementFromRecord(record as Record<string, unknown>)
  const media = extractMedia(record as Record<string, unknown>, publicUrl).map(
    (m) => {
      if (!placement || !brandRef) return m
      // Video bake (per-frame ffmpeg) isn't wired yet — leave it raw.
      if (m.mimeType.startsWith("video/")) return m
      const cid = (() => {
        try {
          return new URL(m.url).searchParams.get("cid")
        } catch {
          return null
        }
      })()
      // X bakes locally from the art URL; Instagram fetches the branded
      // endpoint (which composites server-side using the same placement).
      return new MediaAttachment({
        url: m.url,
        mimeType: m.mimeType,
        alt: m.alt,
        brand: {
          placement,
          artUrl: blobUrlFor(brandRef.cid),
          artMimeType: brandRef.mimeType,
          aspect: brandRef.aspect,
          filter: brandRef.filter,
        },
        brandedUrl: cid
          ? `${base}/xrpc/com.awesumgram.image.branded?cid=${encodeURIComponent(
              cid,
            )}&logo=${encodeURIComponent(JSON.stringify(placement))}`
          : undefined,
      })
    },
  )
  return new SyndicatablePost({
    id: PostId.make(rkey),
    canonicalUrl: CanonicalUrl.make(canonical || "/"),
    content: r.text ?? "",
    media,
    publishedAt: r.createdAt ? new Date(r.createdAt) : new Date(),
  })
}

const receiptRecord = (
  receipt: {
    provider: string
    remoteId: string
    remoteUrl: string
    syndicatedAt: Date
  },
  ownerDid: string,
  collection: string,
  rkey: string,
) => ({
  collection: RECEIPT_COLLECTION,
  record: {
    $type: "com.awesumgram.syndication.receipt",
    subject: { uri: `at://${ownerDid}/${collection}/${rkey}` },
    provider: receipt.provider,
    remoteId: receipt.remoteId,
    remoteUrl: receipt.remoteUrl,
    syndicatedAt: receipt.syndicatedAt.toISOString(),
  },
})

const publicBase = (): string =>
  process.env.OAUTH_PUBLIC_URL ?? process.env.PDS_SERVICE_ENDPOINT ?? ""

/**
 * Server-side syndication dispatch — used by both the admin row buttons
 * and the auto-syndicate-on-publish flow. The Tag lookups happen inside
 * the Effect so the layer wiring in lib/pds.ts decides whether a
 * provider is available; missing providers fail loudly.
 *
 * On success, the receipt is persisted in the repo so the admin UI can
 * show "↗ provider" badges. The Effect resolves to the receipt's
 * remoteUrl for callers that want to surface it.
 */
export const syndicateOne = (
  providerId: ProviderId,
  collection: string,
  rkey: string,
) =>
  Effect.gen(function* () {
    const repo = yield* Repo
    const owner = yield* OwnerAccount
    const record = yield* repo.getRecord({
      collection: Schema.decodeSync(Nsid)(collection),
      rkey: Schema.decodeSync(Rkey)(rkey),
    })
    if (record == null) {
      return yield* Effect.fail(
        new Error(`record ${collection}/${rkey} not found`),
      )
    }
    const brandRef = yield* Effect.promise(() => getBrandRef())
    const post = buildPost(record, collection, rkey, publicBase(), brandRef)

    let receipt: {
      provider: string
      remoteId: string
      remoteUrl: string
      syndicatedAt: Date
    }
    switch (providerId) {
      case "bluesky": {
        const opt = yield* Effect.serviceOption(BlueskySyndicator)
        if (Option.isNone(opt)) {
          return yield* Effect.fail(
            new Error("BSKY_SYNDICATE_HANDLE not configured"),
          )
        }
        receipt = yield* opt.value.syndicate(post)
        break
      }
      case "x": {
        const opt = yield* Effect.serviceOption(XSyndicator)
        if (Option.isNone(opt)) {
          return yield* Effect.fail(new Error("X_CONSUMER_KEY not configured"))
        }
        receipt = yield* opt.value.syndicate(post)
        break
      }
      case "instagram": {
        const opt = yield* Effect.serviceOption(InstagramSyndicator)
        if (Option.isNone(opt)) {
          return yield* Effect.fail(new Error("INSTAGRAM_USER_ID not configured"))
        }
        receipt = yield* opt.value.syndicate(post)
        break
      }
      case "instagram-story": {
        const opt = yield* Effect.serviceOption(InstagramSyndicator)
        if (Option.isNone(opt)) {
          return yield* Effect.fail(new Error("INSTAGRAM_USER_ID not configured"))
        }
        receipt = yield* opt.value.syndicateStory(post)
        break
      }
    }

    yield* repo.createRecord(receiptRecord(receipt, owner.did, collection, rkey))
    return receipt.remoteUrl
  })

const VALID_PROVIDER_IDS: ReadonlySet<ProviderId> = new Set(
  PROVIDERS.map((p) => p.id),
)

export const parseProviderIds = (raw: ReadonlyArray<FormDataEntryValue>): ProviderId[] => {
  const ids = new Set<ProviderId>()
  for (const v of raw) {
    if (typeof v === "string" && VALID_PROVIDER_IDS.has(v as ProviderId)) {
      ids.add(v as ProviderId)
    }
  }
  return [...ids]
}
