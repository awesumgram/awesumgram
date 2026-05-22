import { Context, Effect, Layer, Schema } from "effect"
import { Nsid, Rkey } from "@awesumgram/atproto-primitives/domain"
import { Repo } from "@awesumgram/atproto-pds"
import { CloudflareStream } from "./cloudflare.js"
import { LiveFailed } from "./domain/error.js"

const LIVE_COLLECTION = Schema.decodeSync(Nsid)("com.awesumgram.feed.live")

/**
 * Animated-logo placement metadata key — mirrors @awesumgram/ingest's
 * LOGO_RECORD_KEY. Inlined (it's just a string) so the live package
 * doesn't take a dependency on the ingest package.
 */
const LOGO_RECORD_KEY = "com.awesumgram.logo"

interface LiveRecord {
  readonly status?: string
  readonly "com.awesumgram.cfUid"?: string
  readonly [key: string]: unknown
}

const make = Effect.gen(function* () {
  const repo = yield* Repo
  const cf = yield* CloudflareStream

  /**
   * Begin a broadcast: provision a Cloudflare live input and publish a
   * `com.awesumgram.feed.live` record (status "live") so the feed shows
   * it immediately. Returns the ingest credentials the device streams to.
   */
  const startLive = (input: {
    caption?: string
    /** Opaque animated-logo placement, stored verbatim as metadata. */
    logo?: unknown
  }) =>
    Effect.gen(function* () {
      const liveInput = yield* cf.createLiveInput(input.caption || "live")
      const now = new Date().toISOString()

      const result = yield* repo.createRecord({
        collection: LIVE_COLLECTION,
        record: {
          $type: "com.awesumgram.feed.live",
          text: input.caption ?? "",
          createdAt: now,
          startedAt: now,
          status: "live",
          "com.awesumgram.cfUid": liveInput.uid,
          "com.awesumgram.playbackUrl": liveInput.playbackHls,
          // JSON string, not an object — the AT Data Model forbids floats
          // and the placement is all floats (x/y/scale/rotation).
          ...(input.logo ? { [LOGO_RECORD_KEY]: JSON.stringify(input.logo) } : {}),
        },
      })

      return {
        uri: result.uri,
        rkey: result.rkey,
        cfUid: liveInput.uid,
        playbackUrl: liveInput.playbackHls,
        ingest: {
          whipUrl: liveInput.whipUrl,
          rtmpsUrl: liveInput.rtmpsUrl,
          rtmpsStreamKey: liveInput.rtmpsStreamKey,
        },
      }
    }).pipe(Effect.mapError((cause) => new LiveFailed({ op: "startLive", cause })))

  /**
   * End a broadcast: flip the record to "ended" (keeping the recorded
   * playback URL) and tear down the Cloudflare live input so no further
   * ingest is accepted. Input teardown is best-effort.
   */
  const endLive = (rkeyStr: string) =>
    Effect.gen(function* () {
      const rkey = Schema.decodeSync(Rkey)(rkeyStr)
      const existing = (yield* repo.getRecord({
        collection: LIVE_COLLECTION,
        rkey,
      })) as LiveRecord | null
      if (existing == null) {
        return yield* Effect.fail(
          new LiveFailed({ op: "endLive", cause: new Error(`no live record ${rkeyStr}`) }),
        )
      }

      yield* repo.putRecord({
        collection: LIVE_COLLECTION,
        rkey,
        record: {
          ...existing,
          status: "ended",
          endedAt: new Date().toISOString(),
        },
      })

      const uid = existing["com.awesumgram.cfUid"]
      if (typeof uid === "string" && uid.length > 0) {
        yield* cf.deleteLiveInput(uid).pipe(Effect.ignore)
      }

      return { rkey: rkeyStr }
    }).pipe(Effect.mapError((cause) => new LiveFailed({ op: "endLive", cause })))

  return { startLive, endLive } as const
})

export class LiveIngest extends Context.Tag("@awesumgram/live/LiveIngest")<
  LiveIngest,
  Effect.Effect.Success<typeof make>
>() {
  static readonly Live = Layer.effect(this, make)
}
