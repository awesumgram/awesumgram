import { Config, Context, Effect, Layer, Redacted } from "effect"
import {
  ProviderId,
  RemoteId,
  SyndicationReceipt,
} from "../../domain/receipt.js"
import {
  SyndicationRejected,
  SyndicationTransportError,
} from "../../domain/error.js"
import type { SyndicatablePost } from "../../domain/post.js"

const INSTAGRAM = ProviderId.make("instagram")
const INSTAGRAM_STORY = ProviderId.make("instagram-story")
const GRAPH_API_BASE = "https://graph.facebook.com/v21.0"

interface ContainerResponse {
  readonly id: string
}

interface PublishResponse {
  readonly id: string
}

interface PermalinkResponse {
  readonly permalink: string
  readonly id: string
}

/**
 * Instagram allows max 2200-char caption. We leave headroom and append
 * the canonical URL — Instagram doesn't make caption URLs clickable but
 * they're still readable.
 */
const formatCaption = (post: SyndicatablePost): string => {
  const tail = `\n\n${post.canonicalUrl}`
  const max = 2200 - tail.length - 1
  const body =
    post.content.length > max
      ? `${post.content.slice(0, max - 1).trimEnd()}…`
      : post.content
  return `${body}${tail}`
}

const make = Effect.gen(function* () {
  const igUserId = yield* Config.string("INSTAGRAM_USER_ID")
  const accessToken = yield* Config.redacted("INSTAGRAM_ACCESS_TOKEN")

  const auth = `access_token=${encodeURIComponent(Redacted.value(accessToken))}`

  // Build a container payload for either FEED or STORIES. STORIES wants
  // media_type=STORIES and ignores `caption`; the underlying field
  // (image_url / video_url) is the same. IG infers image vs video from
  // the URL/mimeType — we hint via media[0].mimeType.
  const buildContainer = (post: SyndicatablePost, mode: "feed" | "story") => {
    const item = post.media[0]
    if (!item) {
      throw new SyndicationRejected({
        provider: mode === "story" ? INSTAGRAM_STORY : INSTAGRAM,
        reason: "Instagram requires an image — post has no media URLs",
      })
    }
    const isVideo = item.mimeType.startsWith("video/")
    // For images, prefer the logo-baked branded URL when present (IG
    // fetches the URL itself, so the logo must already be in the pixels).
    const body: Record<string, unknown> = isVideo
      ? { video_url: item.url }
      : { image_url: item.brandedUrl ?? item.url }
    if (mode === "story") {
      body.media_type = "STORIES"
    } else {
      body.caption = formatCaption(post)
    }
    return body
  }

  const runSyndicate = (post: SyndicatablePost, mode: "feed" | "story") =>
    Effect.tryPromise({
      try: async () => {
        const providerId = mode === "story" ? INSTAGRAM_STORY : INSTAGRAM

        const body = buildContainer(post, mode)
        // Step 1: create container.
        const containerRes = await fetch(`${GRAPH_API_BASE}/${igUserId}/media?${auth}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        })
        const containerBody = await containerRes.text()
        if (!containerRes.ok) {
          throw new SyndicationRejected({
            provider: providerId,
            reason: `media container ${containerRes.status}: ${containerBody.slice(0, 300)}`,
          })
        }
        const container = JSON.parse(containerBody) as ContainerResponse

        // Step 2: publish container.
        const publishRes = await fetch(
          `${GRAPH_API_BASE}/${igUserId}/media_publish?${auth}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ creation_id: container.id }),
          },
        )
        const publishBody = await publishRes.text()
        if (!publishRes.ok) {
          throw new SyndicationRejected({
            provider: providerId,
            reason: `media_publish ${publishRes.status}: ${publishBody.slice(0, 300)}`,
          })
        }
        const publish = JSON.parse(publishBody) as PublishResponse

        // Stories expire after 24h — Graph still returns a permalink for
        // the duration of the story. Best-effort fetch; fall back to a
        // constructed URL (works for /p/ feed posts, stories may 404 later).
        let remoteUrl =
          mode === "story"
            ? `https://www.instagram.com/stories/highlights/${publish.id}/`
            : `https://www.instagram.com/p/${publish.id}/`
        try {
          const permalinkRes = await fetch(
            `${GRAPH_API_BASE}/${publish.id}?fields=permalink&${auth}`,
          )
          if (permalinkRes.ok) {
            const j = (await permalinkRes.json()) as PermalinkResponse
            if (j.permalink) remoteUrl = j.permalink
          }
        } catch {
          // fall through with the constructed URL
        }

        return new SyndicationReceipt({
          provider: providerId,
          remoteId: RemoteId.make(publish.id),
          remoteUrl,
          syndicatedAt: new Date(),
        })
      },
      catch: (cause) =>
        cause instanceof SyndicationRejected
          ? cause
          : new SyndicationTransportError({
              provider: mode === "story" ? INSTAGRAM_STORY : INSTAGRAM,
              cause,
            }),
    })

  const syndicate = (post: SyndicatablePost) => runSyndicate(post, "feed")
  const syndicateStory = (post: SyndicatablePost) => runSyndicate(post, "story")

  return { provider: INSTAGRAM, syndicate, syndicateStory } as const
})

/**
 * Instagram (Graph API) syndicator. Two-step container + publish flow.
 *
 * Exposes `syndicate` (feed post) and `syndicateStory` (24h Story).
 * Feed posts support image+caption; Stories support image OR video
 * (no caption — IG ignores it for stories).
 *
 * Requirements:
 * - Instagram Professional account (Business or Creator) linked to a
 *   Facebook Page.
 * - Meta developer app with `instagram_basic` + `instagram_content_publish`
 *   permissions and the IG account's user ID.
 * - Long-lived Page Access Token (Meta has tooling to mint these).
 * - Public image URL — your blob storage must be reachable from Meta's
 *   servers (so OAUTH_PUBLIC_URL must be a real https URL, not localhost).
 *
 * Text-only posts aren't possible per API. SyndicatablePost.media[0].url
 * is what gets posted.
 *
 * Env:
 *   INSTAGRAM_USER_ID         IG user id (numeric, e.g. 17841...)
 *   INSTAGRAM_ACCESS_TOKEN    long-lived Page Access Token
 */
export class InstagramSyndicator extends Context.Tag(
  "@awesumgram/syndication/InstagramSyndicator",
)<InstagramSyndicator, Effect.Effect.Success<typeof make>>() {
  static readonly Live = Layer.effect(this, make)
}
