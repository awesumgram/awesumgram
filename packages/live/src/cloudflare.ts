import { Config, Context, Effect, Layer, Redacted } from "effect"
import { LiveFailed } from "./domain/error.js"

/**
 * A Cloudflare Stream live input, created when a broadcast starts.
 *
 *   - `whipUrl`   : WebRTC (WHIP) publish endpoint — what the phone streams
 *                   to for low-latency, hands-free broadcasting.
 *   - `rtmps*`    : RTMPS fallback for clients that can't do WHIP.
 *   - `playbackHls`: the HLS manifest the public site plays. Derived from
 *                   the account's customer subdomain (parsed off the WHEP
 *                   playback URL Cloudflare returns) plus the input uid.
 */
export interface LiveInput {
  readonly uid: string
  readonly whipUrl: string
  readonly rtmpsUrl: string
  readonly rtmpsStreamKey: string
  readonly playbackHls: string
}

export interface LiveInputStatus {
  readonly uid: string
  /** Cloudflare connection state: "connected" | "disconnected" | … */
  readonly state: string
}

const CF_BASE = "https://api.cloudflare.com/client/v4"

interface CfLiveInputResult {
  uid: string
  rtmps?: { url?: string; streamKey?: string }
  webRTC?: { url?: string }
  webRTCPlayback?: { url?: string }
  status?: { current?: { state?: string } } | null
}

/** Build the HLS manifest URL from the customer subdomain Cloudflare hands back. */
const playbackHls = (uid: string, whepUrl: string | undefined): string => {
  try {
    const host = whepUrl ? new URL(whepUrl).host : ""
    if (host) return `https://${host}/${uid}/manifest/video.m3u8`
  } catch {
    /* fall through */
  }
  return `https://customer-stream.cloudflarestream.com/${uid}/manifest/video.m3u8`
}

const toLiveInput = (r: CfLiveInputResult): LiveInput => ({
  uid: r.uid,
  whipUrl: r.webRTC?.url ?? "",
  rtmpsUrl: r.rtmps?.url ?? "",
  rtmpsStreamKey: r.rtmps?.streamKey ?? "",
  playbackHls: playbackHls(r.uid, r.webRTCPlayback?.url),
})

const make = Effect.gen(function* () {
  const accountId = yield* Config.string("CLOUDFLARE_ACCOUNT_ID")
  const token = yield* Config.redacted("CLOUDFLARE_API_TOKEN")
  const authHeader = `Bearer ${Redacted.value(token)}`

  const call = <T>(
    op: string,
    path: string,
    init?: RequestInit,
  ): Effect.Effect<T, LiveFailed> =>
    Effect.tryPromise({
      try: async () => {
        const res = await fetch(`${CF_BASE}/accounts/${accountId}${path}`, {
          ...init,
          headers: {
            Authorization: authHeader,
            "Content-Type": "application/json",
            ...(init?.headers ?? {}),
          },
        })
        const json = (await res.json()) as {
          success?: boolean
          result?: T
          errors?: unknown
        }
        if (!res.ok || json.success === false) {
          throw new Error(`cloudflare ${res.status}: ${JSON.stringify(json.errors ?? json)}`)
        }
        return json.result as T
      },
      catch: (cause) => new LiveFailed({ op, cause }),
    })

  const createLiveInput = (name: string): Effect.Effect<LiveInput, LiveFailed> =>
    call<CfLiveInputResult>("createLiveInput", "/stream/live_inputs", {
      method: "POST",
      body: JSON.stringify({
        meta: { name },
        // Auto-record so the broadcast survives as an on-demand clip after
        // the stream ends (the playback URL keeps working).
        recording: { mode: "automatic" },
      }),
    }).pipe(Effect.map(toLiveInput))

  const getStatus = (uid: string): Effect.Effect<LiveInputStatus, LiveFailed> =>
    call<CfLiveInputResult>("getLiveInput", `/stream/live_inputs/${uid}`).pipe(
      Effect.map((r) => ({ uid: r.uid, state: r.status?.current?.state ?? "unknown" })),
    )

  const deleteLiveInput = (uid: string): Effect.Effect<void, LiveFailed> =>
    call<unknown>("deleteLiveInput", `/stream/live_inputs/${uid}`, {
      method: "DELETE",
    }).pipe(Effect.asVoid)

  return { createLiveInput, getStatus, deleteLiveInput } as const
})

/**
 * Cloudflare Stream client — wraps the Live Inputs REST API. Single
 * canonical impl; the deployer wires it only when CLOUDFLARE_API_TOKEN is
 * set (see the live layer gate in the app runtime).
 */
export class CloudflareStream extends Context.Tag("@awesumgram/live/CloudflareStream")<
  CloudflareStream,
  Effect.Effect.Success<typeof make>
>() {
  static readonly Live = Layer.effect(this, make)
}
