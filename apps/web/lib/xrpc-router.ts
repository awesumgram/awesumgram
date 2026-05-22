import { Effect, Option, Schema } from "effect"
import { Nsid, Rkey } from "@awesumgram/atproto-primitives/domain"
import { Repo } from "@awesumgram/atproto-pds"
import {
  xrpcGetBlobHandler,
  xrpcGetBlobThumbHandler,
  xrpcGetLatestCommitHandler,
  xrpcGetRecordHandler,
  xrpcGetRepoHandler,
  xrpcListRecordsHandler,
  xrpcListReposHandler,
} from "@awesumgram/atproto-pds/http"
import { Ingest, VideoIngest, WiggleIngest } from "@awesumgram/ingest"
import { composeLogoOnImage, type LogoPlacement } from "@awesumgram/image"
import { LiveIngest } from "@awesumgram/live"
import { isBearerAuthorized } from "./bearer-auth"
import { getBrandLogo, setBrandLogo } from "./brand"
import {
  fanOutSyndication,
  fileBytes,
  ingestResponse,
  logoFromForm,
  providersFromForm,
  retrySyndication,
} from "./native-ingest"
import { runtime } from "./pds"

/**
 * Single XRPC dispatcher behind the `xrpc/[[...params]]` catch-all. The
 * framework reserves the whole `/xrpc/*` namespace (the atproto wire
 * convention), so a consumer's own app routes never collide with it.
 * NSIDs are matched to handlers here rather than scattered across one
 * route file per method — adding a lexicon is a one-line map entry.
 *
 * Two handler shapes feed the maps:
 *   • atproto read endpoints delegate to factory handlers from
 *     @awesumgram/atproto-pds/http (bound to the runtime once);
 *   • awesumgram write endpoints (device-authed via Bearer) are the
 *     local handlers below.
 */
type XrpcHandler = (req: Request) => Promise<Response>

const unauthorized = (): Response =>
  Response.json({ error: "Unauthorized" }, { status: 401 })

const badRequest = (message?: string): Response =>
  Response.json({ error: "InvalidRequest", ...(message ? { message } : {}) }, { status: 400 })

const serverError = (e: unknown): Response => {
  // Effect's tagged errors stringify to just their tag ("IngestFailed"),
  // hiding the real failure (sharp, blob fetch, repo write…). Unwrap the
  // nested `cause` chain so both the server log and the client see it.
  const chain: string[] = []
  let cur: unknown = e
  for (let i = 0; i < 5 && cur != null; i++) {
    chain.push(cur instanceof Error ? `${cur.name}: ${cur.message}` : String(cur))
    cur = (cur as { cause?: unknown }).cause
  }
  console.error("[xrpc] server error:", e, "\ncause chain:", chain)
  return Response.json(
    { error: "InternalServerError", message: chain.join(" ← ") },
    { status: 500 },
  )
}

/**
 * Direct-to-blob upload path: instead of POSTing bytes through the
 * function (capped at 4.5 MB on Vercel), the device uploads media to
 * Vercel Blob and sends us its URL. We fetch the bytes server-side (no
 * inbound request limit), run them through the normal ingest pipeline,
 * then delete the temporary blob. Returns null when no blobUrl was sent
 * (local path — bytes come through the multipart body instead).
 */
const bytesFromBlobUrl = async (
  url: string,
): Promise<{ bytes: Uint8Array; mimeType: string }> => {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`fetch blob ${res.status}`)
  const mimeType = res.headers.get("content-type") || "application/octet-stream"
  return { bytes: new Uint8Array(await res.arrayBuffer()), mimeType }
}

const cleanupBlob = async (url: string): Promise<void> => {
  try {
    const { del } = await import("@vercel/blob")
    await del(url)
  } catch {
    /* best-effort — orphan temp blobs can be GC'd later */
  }
}

// ----- atproto write endpoints (inline; Bearer-authed) --------------------

const putRecord: XrpcHandler = async (req) => {
  if (!isBearerAuthorized(req)) return unauthorized()
  let body: { collection?: string; rkey?: string; text?: string }
  try {
    body = (await req.json()) as typeof body
  } catch {
    return badRequest()
  }
  if (
    typeof body.collection !== "string" ||
    typeof body.rkey !== "string" ||
    typeof body.text !== "string"
  ) {
    return badRequest("collection + rkey + text required")
  }
  try {
    await runtime.runPromise(
      Effect.gen(function* () {
        const repo = yield* Repo
        const nsid = Schema.decodeSync(Nsid)(body.collection as string)
        const rk = Schema.decodeSync(Rkey)(body.rkey as string)
        const existing = yield* repo.getRecord({ collection: nsid, rkey: rk })
        const base = (existing ?? {}) as Record<string, unknown>
        yield* repo.putRecord({ collection: nsid, rkey: rk, record: { ...base, text: body.text } })
      }),
    )
    return Response.json({ ok: true })
  } catch (e) {
    return serverError(e)
  }
}

const deleteRecord: XrpcHandler = async (req) => {
  if (!isBearerAuthorized(req)) return unauthorized()
  let body: { collection?: string; rkey?: string }
  try {
    body = (await req.json()) as { collection?: string; rkey?: string }
  } catch {
    return badRequest()
  }
  if (typeof body.collection !== "string" || typeof body.rkey !== "string") {
    return badRequest("collection + rkey required")
  }
  try {
    await runtime.runPromise(
      Effect.gen(function* () {
        const repo = yield* Repo
        yield* repo.deleteRecord({
          collection: Schema.decodeSync(Nsid)(body.collection as string),
          rkey: Schema.decodeSync(Rkey)(body.rkey as string),
        })
      }),
    )
    return Response.json({ ok: true })
  } catch (e) {
    return serverError(e)
  }
}

// ----- awesumgram ingest (device-authed) ----------------------------------

const ingestImage: XrpcHandler = async (req) => {
  if (!isBearerAuthorized(req)) return unauthorized()
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return badRequest()
  }
  const blobUrl = form.get("blobUrl")
  const file = form.get("image")
  let bytes: Uint8Array
  let mimeType: string
  if (typeof blobUrl === "string" && blobUrl.length > 0) {
    const fetched = await bytesFromBlobUrl(blobUrl).catch(() => null)
    if (!fetched) return badRequest("blob fetch failed")
    bytes = fetched.bytes
    mimeType = fetched.mimeType
  } else if (file instanceof File && file.size > 0) {
    bytes = await fileBytes(file)
    mimeType = file.type || "image/jpeg"
  } else {
    return badRequest("missing image")
  }
  const caption = form.get("caption")
  const logo = logoFromForm(form)
  const providers = providersFromForm(form)
  try {
    const result = await runtime.runPromise(
      Effect.gen(function* () {
        const svc = yield* Ingest
        return yield* svc.ingestImage({
          bytes,
          mimeType: mimeType || "image/jpeg",
          caption: typeof caption === "string" && caption.length > 0 ? caption : undefined,
          logo,
        })
      }),
    )
    const collection = "app.bsky.feed.post"
    await fanOutSyndication(providers, collection, result.rkey)
    if (typeof blobUrl === "string") void cleanupBlob(blobUrl)
    return Response.json(ingestResponse(collection, result.rkey))
  } catch (e) {
    return serverError(e)
  }
}

const ingestVideo: XrpcHandler = async (req) => {
  if (!isBearerAuthorized(req)) return unauthorized()
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return badRequest()
  }
  const blobUrl = form.get("blobUrl")
  const file = form.get("video")
  let bytes: Uint8Array
  let mimeType: string
  if (typeof blobUrl === "string" && blobUrl.length > 0) {
    const fetched = await bytesFromBlobUrl(blobUrl).catch(() => null)
    if (!fetched) return badRequest("blob fetch failed")
    bytes = fetched.bytes
    mimeType = fetched.mimeType
  } else if (file instanceof File && file.size > 0) {
    bytes = await fileBytes(file)
    mimeType = file.type || "video/mp4"
  } else {
    return badRequest("missing video")
  }
  const caption = form.get("caption")
  const alt = form.get("alt")
  const muted = form.get("muted") === "true"
  const logo = logoFromForm(form)
  const providers = providersFromForm(form)
  try {
    const result = await runtime.runPromise(
      Effect.gen(function* () {
        const svc = yield* VideoIngest
        return yield* svc.ingestVideo({
          bytes,
          mimeType: mimeType || "video/mp4",
          caption: typeof caption === "string" && caption.length > 0 ? caption : undefined,
          alt: typeof alt === "string" && alt.length > 0 ? alt : undefined,
          muted,
          logo,
        })
      }),
    )
    const collection = "app.bsky.feed.post"
    await fanOutSyndication(providers, collection, result.rkey)
    if (typeof blobUrl === "string") void cleanupBlob(blobUrl)
    return Response.json(ingestResponse(collection, result.rkey))
  } catch (e) {
    return serverError(e)
  }
}

const ingestWiggle: XrpcHandler = async (req) => {
  if (!isBearerAuthorized(req)) return unauthorized()
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return badRequest()
  }
  // Wiggle is now a single animated WebP (encoded on-device via libwebp):
  // one blob, no per-frame storage. Bytes arrive direct-to-blob (blobUrl)
  // or as a multipart "webp" file (local).
  const blobUrl = form.get("blobUrl")
  const webp = form.get("webp")
  let bytes: Uint8Array
  let mimeType: string
  if (typeof blobUrl === "string" && blobUrl.length > 0) {
    const fetched = await bytesFromBlobUrl(blobUrl).catch(() => null)
    if (!fetched) return badRequest("blob fetch failed")
    bytes = fetched.bytes
    mimeType = fetched.mimeType || "image/webp"
  } else if (webp instanceof File && webp.size > 0) {
    bytes = await fileBytes(webp)
    mimeType = webp.type || "image/webp"
  } else {
    return badRequest("missing webp")
  }
  const caption = form.get("caption")
  const fpsRaw = form.get("fps")
  const directionRaw = form.get("direction")
  const fps = typeof fpsRaw === "string" && fpsRaw.length > 0 ? Number(fpsRaw) : undefined
  const direction =
    directionRaw === "forward" || directionRaw === "ping-pong" ? directionRaw : undefined
  const logo = logoFromForm(form)
  const providers = providersFromForm(form)
  try {
    const result = await runtime.runPromise(
      Effect.gen(function* () {
        const svc = yield* WiggleIngest
        return yield* svc.ingestWiggleAnimated({
          bytes,
          mimeType,
          caption: typeof caption === "string" && caption.length > 0 ? caption : undefined,
          fps,
          direction,
          logo,
        })
      }),
    )
    const collection = "com.awesumgram.feed.wiggle"
    await fanOutSyndication(providers, collection, result.rkey)
    if (typeof blobUrl === "string") void cleanupBlob(blobUrl)
    return Response.json(ingestResponse(collection, result.rkey))
  } catch (e) {
    console.error("[ingest.wiggle] failed:", e)
    return serverError(e)
  }
}

// ----- live broadcast (device-authed) -------------------------------------

const liveStart: XrpcHandler = async (req) => {
  if (!isBearerAuthorized(req)) return unauthorized()
  // Caption + logo are both optional, so an empty/absent body is valid —
  // don't 400 on it (an empty multipart FormData fails to parse).
  let form: FormData | null = null
  try {
    form = await req.formData()
  } catch {
    form = null
  }
  const caption = form?.get("caption") ?? null
  const logo = form ? logoFromForm(form) : undefined
  try {
    const result = await runtime.runPromise(
      Effect.gen(function* () {
        const svc = yield* Effect.serviceOption(LiveIngest)
        if (Option.isNone(svc)) return null
        return yield* svc.value.startLive({
          caption: typeof caption === "string" && caption.length > 0 ? caption : undefined,
          logo,
        })
      }),
    )
    if (result == null) {
      return Response.json(
        { error: "NotConfigured", message: "live streaming is not set up (CLOUDFLARE_API_TOKEN)" },
        { status: 501 },
      )
    }
    return Response.json(result)
  } catch (e) {
    console.error("[live.start] failed:", e)
    return serverError(e)
  }
}

const liveEnd: XrpcHandler = async (req) => {
  if (!isBearerAuthorized(req)) return unauthorized()
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return badRequest()
  }
  const rkey = form.get("rkey")
  if (typeof rkey !== "string" || rkey.length === 0) return badRequest("missing rkey")
  try {
    const result = await runtime.runPromise(
      Effect.gen(function* () {
        const svc = yield* Effect.serviceOption(LiveIngest)
        if (Option.isNone(svc)) return null
        return yield* svc.value.endLive(rkey)
      }),
    )
    if (result == null) {
      return Response.json(
        { error: "NotConfigured", message: "live streaming is not set up" },
        { status: 501 },
      )
    }
    return Response.json(result)
  } catch (e) {
    console.error("[live.end] failed:", e)
    return serverError(e)
  }
}

// ----- branded media (public) ---------------------------------------------

const parseBrandedLogo = (raw: string | null): LogoPlacement | undefined => {
  if (!raw) return undefined
  try {
    const p = JSON.parse(raw) as Record<string, unknown>
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined)
    const x = n(p.x)
    const y = n(p.y)
    const widthFrac = n(p.widthFrac)
    if (x === undefined || y === undefined || widthFrac === undefined) return undefined
    return { x, y, widthFrac, scale: n(p.scale) ?? 1, rotation: n(p.rotation) ?? 0 }
  } catch {
    return undefined
  }
}

/**
 * Serve a logo-baked JPEG of a public blob — for providers that fetch a
 * URL rather than accepting bytes (Instagram). Public + cacheable: it
 * only re-renders a logo (from the query) onto an already-public blob.
 * Returns the raw blob if no/invalid logo is supplied.
 */
const imageBranded: XrpcHandler = async (req) => {
  const url = new URL(req.url)
  const cid = url.searchParams.get("cid")
  if (!cid) return badRequest("missing cid")
  const placement = parseBrandedLogo(url.searchParams.get("logo"))
  const blobUrl = `${url.origin}/xrpc/com.atproto.sync.getBlob?cid=${encodeURIComponent(cid)}`
  const fetched = await bytesFromBlobUrl(blobUrl).catch(() => null)
  if (!fetched) return badRequest("blob fetch failed")
  const cache = "public, max-age=31536000, immutable"
  // Load the deployment's brand logo; without a placement or a configured
  // logo there's nothing to bake — serve the raw blob.
  const brandLogo = placement ? await getBrandLogo() : null
  if (!placement || !brandLogo) {
    return new Response(fetched.bytes as BodyInit, {
      headers: { "Content-Type": fetched.mimeType, "Cache-Control": cache },
    })
  }
  try {
    const out = await composeLogoOnImage(fetched.bytes, placement, {
      logo: brandLogo,
      jpeg: true,
    })
    return new Response(out as BodyInit, {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": cache },
    })
  } catch (e) {
    console.error("[image.branded] failed:", e)
    return serverError(e)
  }
}

// ----- brand logo upload (device-authed) ----------------------------------

const brandSetLogo: XrpcHandler = async (req) => {
  if (!isBearerAuthorized(req)) return unauthorized()
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return badRequest()
  }
  const file = form.get("logo")
  if (!(file instanceof File) || file.size === 0) return badRequest("missing logo")
  const mimeType = file.type || "image/png"
  if (!mimeType.startsWith("image/svg") && mimeType !== "image/png") {
    return badRequest("logo must be SVG or PNG")
  }
  const filter = form.get("filter") === "none" ? "none" : "wobble"
  try {
    await setBrandLogo(await fileBytes(file), mimeType, filter)
    return Response.json({ ok: true })
  } catch (e) {
    console.error("[brand.setLogo] failed:", e)
    return serverError(e)
  }
}

// ----- re-syndicate (device-authed) ---------------------------------------

const syndicateRetry: XrpcHandler = async (req) => {
  if (!isBearerAuthorized(req)) return unauthorized()
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return badRequest()
  }
  const collection = form.get("collection")
  const rkey = form.get("rkey")
  if (typeof collection !== "string" || collection.length === 0) {
    return badRequest("missing collection")
  }
  if (typeof rkey !== "string" || rkey.length === 0) {
    return badRequest("missing rkey")
  }
  const providers = providersFromForm(form)
  if (providers.length === 0) return badRequest("no valid providers")
  try {
    const results = await retrySyndication(providers, collection, rkey)
    return Response.json({ results })
  } catch (e) {
    console.error("[syndicate.retry] failed:", e)
    return serverError(e)
  }
}

// ----- dispatch maps ------------------------------------------------------

const GET_HANDLERS: Record<string, XrpcHandler> = {
  "com.atproto.repo.getRecord": xrpcGetRecordHandler(runtime),
  "com.atproto.repo.listRecords": xrpcListRecordsHandler(runtime),
  "com.atproto.sync.getBlob": xrpcGetBlobHandler(runtime),
  "com.atproto.sync.getLatestCommit": xrpcGetLatestCommitHandler(runtime),
  "com.atproto.sync.getRepo": xrpcGetRepoHandler(runtime),
  "com.atproto.sync.listRepos": xrpcListReposHandler(runtime),
  "com.awesumgram.image.getThumb": xrpcGetBlobThumbHandler(runtime),
  "com.awesumgram.image.branded": imageBranded,
}

const POST_HANDLERS: Record<string, XrpcHandler> = {
  "com.atproto.repo.putRecord": putRecord,
  "com.atproto.repo.deleteRecord": deleteRecord,
  "com.awesumgram.ingest.image": ingestImage,
  "com.awesumgram.ingest.video": ingestVideo,
  "com.awesumgram.ingest.wiggle": ingestWiggle,
  "com.awesumgram.live.start": liveStart,
  "com.awesumgram.live.end": liveEnd,
  "com.awesumgram.syndicate.retry": syndicateRetry,
  "com.awesumgram.brand.setLogo": brandSetLogo,
}

/** Route an XRPC call to its handler by method + NSID (the path segment). */
export const handleXrpc = (
  method: "GET" | "POST",
  nsid: string,
  req: Request,
): Promise<Response> => {
  const handler = (method === "GET" ? GET_HANDLERS : POST_HANDLERS)[nsid]
  if (!handler) {
    return Promise.resolve(
      Response.json(
        { error: "MethodNotImplemented", message: `unknown XRPC method: ${nsid}` },
        { status: 404 },
      ),
    )
  }
  return handler(req)
}
