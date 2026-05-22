import { createHmac } from "node:crypto"
import { Config, Context, Effect, Layer, Redacted } from "effect"
import OAuth from "oauth-1.0a"
import sharp from "sharp"
import { composeLogoLoopGif, composeLogoOnAnimatedGif } from "@awesumgram/image"
import {
  ProviderId,
  RemoteId,
  SyndicationReceipt,
} from "../../domain/receipt.js"
import {
  SyndicationRejected,
  SyndicationTransportError,
} from "../../domain/error.js"
import type { MediaAttachment } from "../../domain/post.js"
import type { SyndicatablePost } from "../../domain/post.js"

const X = ProviderId.make("x")
const X_TWEET_URL = "https://api.x.com/2/tweets"
// v2 media upload. The legacy v1.1 upload.twitter.com endpoint still
// returns media ids, but v2 /2/tweets rejects them ("media IDs are
// invalid") — X migrated media to v2, so we must use the v2 chunked
// endpoints to get ids that /2/tweets accepts.
const X_MEDIA_BASE = "https://api.x.com/2/media/upload"

// X tweet text caps at 280 chars (free tier).
const MAX_TWEET_LENGTH = 280

// Just the caption — NO canonical URL in the tweet body (a trailing link
// tanks X reach). The backlink rides in the media alt text instead. An
// empty caption ⇒ empty string ⇒ media-only tweet, no text.
const formatTweetText = (post: SyndicatablePost): string =>
  post.content.length > MAX_TWEET_LENGTH
    ? `${post.content.slice(0, MAX_TWEET_LENGTH - 1).trimEnd()}…`
    : post.content

interface OAuthHelper {
  authorize: (
    req: { url: string; method: string; data?: Record<string, string> },
    token: { key: string; secret: string },
  ) => unknown
  toHeader: (oauth: unknown) => { Authorization: string }
}

type MediaCategory = "tweet_image" | "tweet_video" | "tweet_gif"

const categorize = (mimeType: string): MediaCategory | null => {
  if (mimeType.startsWith("image/gif")) return "tweet_gif"
  if (mimeType.startsWith("image/")) return "tweet_image"
  if (mimeType.startsWith("video/")) return "tweet_video"
  return null
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms))

// v2 media responses wrap everything in `data`; the id is `data.id`
// (string), and video/gif carry `data.processing_info`.
interface MediaUploadResponse {
  readonly data?: {
    readonly id?: string
    readonly processing_info?: {
      readonly state: "pending" | "in_progress" | "succeeded" | "failed"
      readonly check_after_secs?: number
      readonly error?: { readonly message?: string }
    }
  }
}

const make = Effect.gen(function* () {
  const consumerKey = yield* Config.string("X_CONSUMER_KEY")
  const consumerSecret = yield* Config.redacted("X_CONSUMER_SECRET")
  const accessToken = yield* Config.redacted("X_ACCESS_TOKEN")
  const accessTokenSecret = yield* Config.redacted("X_ACCESS_TOKEN_SECRET")
  const handle = yield* Config.string("X_HANDLE")

  // OAuth 1.0a is what X still requires for user-context POSTs.
  const oauth = new (OAuth as new (opts: unknown) => OAuthHelper)({
    consumer: { key: consumerKey, secret: Redacted.value(consumerSecret) },
    signature_method: "HMAC-SHA1",
    hash_function(baseString: string, key: string): string {
      return createHmac("sha1", key).update(baseString).digest("base64")
    },
  })

  const tokenForOauth = {
    key: Redacted.value(accessToken),
    secret: Redacted.value(accessTokenSecret),
  }

  /**
   * Compute the Authorization header for a request. Pass `data` only for
   * application/x-www-form-urlencoded bodies — multipart and JSON bodies
   * aren't included in the OAuth 1.0a signature base string.
   */
  const authFor = (
    url: string,
    method: string,
    data?: Record<string, string>,
  ): string =>
    oauth.toHeader(oauth.authorize({ url, method, data }, tokenForOauth))
      .Authorization

  /**
   * Pull blob bytes off our public URL — syndicators receive
   * SyndicatablePost.media[].url which is our PDS getBlob endpoint.
   */
  const fetchMediaBytes = async (
    item: MediaAttachment,
  ): Promise<{ bytes: Uint8Array; mimeType: string }> => {
    const res = await fetch(item.url)
    if (!res.ok) {
      throw new SyndicationRejected({
        provider: X,
        reason: `fetch media ${item.url} → HTTP ${res.status}`,
      })
    }
    const buf = await res.arrayBuffer()
    return {
      bytes: new Uint8Array(buf),
      mimeType: res.headers.get("content-type") ?? item.mimeType,
    }
  }

  /**
   * v2 chunked upload (works for image, gif, and video alike):
   *   INIT  POST /2/media/upload/initialize        (JSON)
   *   APPEND POST /2/media/upload/{id}/append      (multipart, 1 chunk)
   *   FINAL POST /2/media/upload/{id}/finalize
   *   STATUS GET /2/media/upload/{id}              (poll if processing)
   * Our media is small (a few KB–MB) so a single APPEND chunk is plenty.
   * Images return no processing_info → the poll loop is skipped. JSON +
   * multipart bodies aren't part of the OAuth 1.0a signature, so authFor
   * signs the URL only.
   */
  const uploadV2 = async (
    bytes: Uint8Array,
    mimeType: string,
    category: MediaCategory,
  ): Promise<string> => {
    // INIT
    const initUrl = `${X_MEDIA_BASE}/initialize`
    const initRes = await fetch(initUrl, {
      method: "POST",
      headers: {
        Authorization: authFor(initUrl, "POST"),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        media_type: mimeType,
        total_bytes: bytes.length,
        media_category: category,
      }),
    })
    const initBody = await initRes.text()
    if (!initRes.ok) {
      throw new SyndicationRejected({
        provider: X,
        reason: `media INIT ${initRes.status}: ${initBody.slice(0, 300)}`,
      })
    }
    const mediaId = (JSON.parse(initBody) as MediaUploadResponse).data?.id
    if (!mediaId) {
      throw new SyndicationRejected({
        provider: X,
        reason: `media INIT: no data.id (${initBody.slice(0, 200)})`,
      })
    }

    // APPEND (single chunk) — multipart.
    const appendUrl = `${X_MEDIA_BASE}/${mediaId}/append`
    const fd = new FormData()
    fd.set("segment_index", "0")
    fd.set("media", new Blob([bytes as BlobPart], { type: mimeType }))
    const appendRes = await fetch(appendUrl, {
      method: "POST",
      headers: { Authorization: authFor(appendUrl, "POST") },
      body: fd,
    })
    if (!appendRes.ok) {
      const txt = await appendRes.text()
      throw new SyndicationRejected({
        provider: X,
        reason: `media APPEND ${appendRes.status}: ${txt.slice(0, 300)}`,
      })
    }

    // FINALIZE
    const finalizeUrl = `${X_MEDIA_BASE}/${mediaId}/finalize`
    const finalizeRes = await fetch(finalizeUrl, {
      method: "POST",
      headers: { Authorization: authFor(finalizeUrl, "POST") },
    })
    const finalizeBody = await finalizeRes.text()
    if (!finalizeRes.ok) {
      throw new SyndicationRejected({
        provider: X,
        reason: `media FINALIZE ${finalizeRes.status}: ${finalizeBody.slice(0, 300)}`,
      })
    }

    // STATUS poll while X transcodes (gif/video). Images skip this.
    let processing = (JSON.parse(finalizeBody) as MediaUploadResponse).data
      ?.processing_info
    let attempt = 0
    while (processing && processing.state !== "succeeded") {
      if (processing.state === "failed") {
        throw new SyndicationRejected({
          provider: X,
          reason: `media processing failed: ${processing.error?.message ?? "unknown"}`,
        })
      }
      if (attempt >= 20) {
        throw new SyndicationRejected({
          provider: X,
          reason: "media processing timed out (>20 polls)",
        })
      }
      await sleep(Math.max(1, processing.check_after_secs ?? 1) * 1000)
      // STATUS is GET /2/media/upload?command=STATUS&media_id=… — query
      // params, which OAuth 1.0a must include in the signature, so pass
      // them as `data` and sign the bare base URL.
      const statusParams = { command: "STATUS", media_id: mediaId }
      const statusUrl = `${X_MEDIA_BASE}?${new URLSearchParams(statusParams)}`
      const statusRes = await fetch(statusUrl, {
        headers: { Authorization: authFor(X_MEDIA_BASE, "GET", statusParams) },
      })
      if (!statusRes.ok) {
        const txt = await statusRes.text()
        throw new SyndicationRejected({
          provider: X,
          reason: `media STATUS ${statusRes.status}: ${txt.slice(0, 300)}`,
        })
      }
      processing = (JSON.parse(await statusRes.text()) as MediaUploadResponse)
        .data?.processing_info
      attempt += 1
    }

    return mediaId
  }

  /**
   * Set alt text on an uploaded media object (v2 media/metadata). We stash
   * the canonical URL here so the post keeps its backlink without a
   * reach-killing link in the tweet body. Best-effort: never fail over it.
   */
  const setMediaAlt = async (mediaId: string, altText: string): Promise<void> => {
    const url = `${X_MEDIA_BASE.replace("/upload", "/metadata")}`
    try {
      await fetch(url, {
        method: "POST",
        headers: {
          Authorization: authFor(url, "POST"),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          id: mediaId,
          metadata: { alt_text: { text: altText.slice(0, 1000) } },
        }),
      })
    } catch {
      // best-effort
    }
  }

  // Fetch the brand logo art (svg/png) off its public URL, shaped for the
  // @awesumgram/image bakers.
  const fetchLogoArt = async (brand: NonNullable<MediaAttachment["brand"]>) => {
    const res = await fetch(brand.artUrl)
    if (!res.ok) {
      throw new SyndicationRejected({
        provider: X,
        reason: `fetch logo art ${brand.artUrl} → HTTP ${res.status}`,
      })
    }
    return {
      bytes: new Uint8Array(await res.arrayBuffer()),
      mimeType: brand.artMimeType,
      aspect: brand.aspect,
      filter: brand.filter,
    }
  }

  const uploadMedia = async (item: MediaAttachment): Promise<string | null> => {
    let { bytes, mimeType } = await fetchMediaBytes(item)

    if (item.brand) {
      // Bake the brand logo into the off-platform asset. Stills become a
      // short looping gif (a static JPEG can't show the wobble); already-
      // animated wiggles (webp) get a per-frame logo and re-encode to gif.
      // Video is left untouched for now (per-frame ffmpeg is a later pass).
      const logo = await fetchLogoArt(item.brand)
      const placement = item.brand.placement
      if (mimeType.startsWith("image/webp") || mimeType.startsWith("image/gif")) {
        bytes = await composeLogoOnAnimatedGif(bytes, placement, { logo })
        mimeType = "image/gif"
      } else if (mimeType.startsWith("image/")) {
        bytes = await composeLogoLoopGif(bytes, placement, { logo })
        mimeType = "image/gif"
      }
    } else if (mimeType.startsWith("image/webp")) {
      // No logo: X still rejects animated webp, so convert to a plain gif.
      bytes = new Uint8Array(await sharp(bytes, { animated: true }).gif().toBuffer())
      mimeType = "image/gif"
    }

    const category = categorize(mimeType)
    if (category == null) return null
    return uploadV2(bytes, mimeType, category)
  }

  const syndicate = (post: SyndicatablePost) =>
    Effect.tryPromise({
      try: async () => {
        // X allows ≤4 images per tweet OR exactly 1 video. We only ever
        // send 1 media item (image/wiggle.mp4/video), but cap to 4 as a
        // defensive measure if the post shape ever changes.
        const mediaIds: string[] = []
        for (const item of post.media.slice(0, 4)) {
          const id = await uploadMedia(item)
          if (id) {
            mediaIds.push(id)
            // Backlink lives in alt text, not the tweet body.
            await setMediaAlt(id, String(post.canonicalUrl))
          }
        }

        const text = formatTweetText(post)
        const tweetBody: Record<string, unknown> = {}
        // Omit text entirely when there's no caption — a media-only tweet.
        if (text.length > 0) tweetBody.text = text
        if (mediaIds.length > 0) {
          tweetBody.media = { media_ids: mediaIds }
        }
        const res = await fetch(X_TWEET_URL, {
          method: "POST",
          headers: {
            Authorization: authFor(X_TWEET_URL, "POST"),
            "Content-Type": "application/json",
          },
          body: JSON.stringify(tweetBody),
        })
        const body = await res.text()
        if (!res.ok) {
          const reason = body.length > 0 ? body.slice(0, 300) : `HTTP ${res.status}`
          throw new SyndicationRejected({ provider: X, reason })
        }
        const parsed = JSON.parse(body) as { data?: { id?: string; text?: string } }
        const id = parsed.data?.id
        if (!id) {
          throw new SyndicationRejected({ provider: X, reason: "no tweet id in response" })
        }
        return new SyndicationReceipt({
          provider: X,
          remoteId: RemoteId.make(id),
          remoteUrl: `https://x.com/${handle}/status/${id}`,
          syndicatedAt: new Date(),
        })
      },
      catch: (cause) =>
        cause instanceof SyndicationRejected
          ? cause
          : new SyndicationTransportError({ provider: X, cause }),
    })

  return { provider: X, syndicate } as const
})

/**
 * X / Twitter syndicator using OAuth 1.0a (user-context posting).
 *
 * Posts text + canonical URL backlink. If post.media is non-empty, each
 * item is fetched off the provided URL, uploaded to X v1.1
 * media/upload.json (simple POST for images, chunked + STATUS poll for
 * video / gif), and referenced via media.media_ids on the v2 POST
 * /2/tweets call.
 *
 * Env (all required):
 *   X_CONSUMER_KEY            from your X developer app
 *   X_CONSUMER_SECRET         from your X developer app
 *   X_ACCESS_TOKEN            user-level access token from the app dashboard
 *   X_ACCESS_TOKEN_SECRET     user-level access token secret
 *   X_HANDLE                  your X username (no @), used to build the URL
 *
 * X's free tier caps at 17 posts/day. Media uploads themselves aren't
 * counted against that quota.
 */
export class XSyndicator extends Context.Tag("@awesumgram/syndication/XSyndicator")<
  XSyndicator,
  Effect.Effect.Success<typeof make>
>() {
  static readonly Live = Layer.effect(this, make)
}
