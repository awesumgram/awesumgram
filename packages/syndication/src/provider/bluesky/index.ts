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

const BLUESKY = ProviderId.make("bluesky")
const APP_BSKY_FEED_POST = "app.bsky.feed.post"

interface BskySession {
  readonly accessJwt: string
  readonly did: string
  readonly handle: string
  readonly cachedAt: number
}

const SESSION_TTL_MS = 90 * 60 * 1000 // 90 minutes (access tokens last ~2h)

/**
 * Compose the syndicated post body — Bluesky's hard cap is 300 chars, so
 * truncate the original content and append a backlink to the canonical URL.
 */
const formatPostText = (post: SyndicatablePost): string => {
  const tailRaw = `\n\n${post.canonicalUrl}`
  const max = 300 - tailRaw.length - 1 // -1 for ellipsis safety
  const body = post.content.length > max ? `${post.content.slice(0, max - 1).trimEnd()}…` : post.content
  return `${body}${tailRaw}`
}

const make = Effect.gen(function* () {
  const handle = yield* Config.string("BSKY_SYNDICATE_HANDLE")
  const password = yield* Config.redacted("BSKY_SYNDICATE_PASSWORD")
  const pdsUrl = yield* Config.string("BSKY_SYNDICATE_PDS_URL").pipe(
    Config.withDefault("https://bsky.social"),
  )

  let session: BskySession | null = null

  const ensureSession = async (): Promise<BskySession> => {
    if (session && Date.now() - session.cachedAt < SESSION_TTL_MS) return session
    const res = await fetch(`${pdsUrl}/xrpc/com.atproto.server.createSession`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        identifier: handle,
        password: Redacted.value(password),
      }),
    })
    if (!res.ok) {
      const body = await res.text().catch(() => "(no body)")
      throw new Error(`bsky createSession ${res.status}: ${body}`)
    }
    const json = (await res.json()) as { accessJwt: string; did: string; handle: string }
    session = {
      accessJwt: json.accessJwt,
      did: json.did,
      handle: json.handle,
      cachedAt: Date.now(),
    }
    return session
  }

  const syndicate = (post: SyndicatablePost) =>
    Effect.gen(function* () {
      const sess = yield* Effect.tryPromise({
        try: ensureSession,
        catch: (cause) => new SyndicationTransportError({ provider: BLUESKY, cause }),
      })

      const record = {
        $type: APP_BSKY_FEED_POST,
        text: formatPostText(post),
        createdAt: post.publishedAt.toISOString(),
      }

      const result = yield* Effect.tryPromise({
        try: async () => {
          const res = await fetch(`${pdsUrl}/xrpc/com.atproto.repo.createRecord`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${sess.accessJwt}`,
            },
            body: JSON.stringify({
              repo: sess.did,
              collection: APP_BSKY_FEED_POST,
              record,
            }),
          })
          const body = await res.text()
          if (!res.ok) {
            const reason = body.length > 0 ? body.slice(0, 200) : `HTTP ${res.status}`
            throw new SyndicationRejected({ provider: BLUESKY, reason })
          }
          return JSON.parse(body) as { uri: string; cid: string }
        },
        catch: (cause) => {
          if (cause instanceof SyndicationRejected) return cause
          return new SyndicationTransportError({ provider: BLUESKY, cause })
        },
      })

      const rkey = result.uri.split("/").pop() ?? "unknown"
      const remoteUrl = `https://bsky.app/profile/${sess.handle}/post/${rkey}`
      return new SyndicationReceipt({
        provider: BLUESKY,
        remoteId: RemoteId.make(result.uri),
        remoteUrl,
        syndicatedAt: new Date(),
      })
    })

  return { provider: BLUESKY, syndicate } as const
})

/**
 * Bluesky syndicator using app-password auth (com.atproto.server.createSession
 * + com.atproto.repo.createRecord). Posts text + backlink — image / video
 * mirroring requires uploading blobs to the target PDS first, deferred.
 *
 * Env:
 *   BSKY_SYNDICATE_HANDLE     your Bluesky handle (e.g. alice.bsky.social)
 *   BSKY_SYNDICATE_PASSWORD   an app password (NOT your main password)
 *   BSKY_SYNDICATE_PDS_URL    optional, defaults to https://bsky.social
 */
export class BlueskySyndicator extends Context.Tag("@awesumgram/syndication/BlueskySyndicator")<
  BlueskySyndicator,
  Effect.Effect.Success<typeof make>
>() {
  static readonly Live = Layer.effect(this, make)
}
