import { Effect } from "effect"
import { issueSignedToken, presignUrl } from "@vercel/blob"
import { OwnerAccount } from "@awesumgram/atproto-identity"
import {
  ingestImageHandler,
  ingestTextHandler,
  ingestVideoHandler,
  ingestWiggleFramesFromVideoHandler,
  ingestWiggleFramesHandler,
  ingestWiggleFromVideoHandler,
  ingestWiggleHandler,
} from "@awesumgram/ingest/http"
import { isBearerAuthorized, mintBearerToken, verifyPassword } from "./bearer-auth"
import { runtime } from "./pds"
import { enabledProviders } from "./syndicate"

/**
 * Dispatcher behind the `api/awesum/[[...params]]` catch-all. Everything
 * the framework exposes over plain HTTP (not the atproto XRPC wire) lives
 * under the reserved `/api/awesum/*` prefix, so a consumer's own
 * `/api/*` routes never collide with framework endpoints.
 *
 * Key = the path after /api/awesum/ (e.g. "ingest/image", "auth/pair",
 * "providers"). Ingest endpoints reuse the @awesumgram/ingest/http factory
 * handlers (INGEST_SECRET-authed); the rest are local.
 */
type Handler = (req: Request) => Promise<Response>

const providers: Handler = async (req) => {
  if (!isBearerAuthorized(req)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 })
  }
  return Response.json(enabledProviders().map((p) => ({ id: p.id, label: p.label })))
}

const authPair: Handler = async (req) => {
  let body: { password?: string }
  try {
    body = (await req.json()) as { password?: string }
  } catch {
    return Response.json({ error: "InvalidRequest" }, { status: 400 })
  }
  if (typeof body.password !== "string" || body.password.length === 0) {
    return Response.json({ error: "InvalidRequest" }, { status: 400 })
  }
  if (!verifyPassword(body.password)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 })
  }
  const owner = await runtime.runPromise(
    Effect.gen(function* () {
      const o = yield* OwnerAccount
      return { did: o.did, handle: o.handle }
    }),
  )
  return Response.json({ token: mintBearerToken(), did: owner.did, handle: owner.handle })
}

/**
 * Mint a presigned Vercel Blob PUT URL so the device can upload media
 * straight to Blob, bypassing the 4.5 MB serverless request limit (the
 * ingest endpoints then fetch it server-side). All the crypto/signing
 * happens here on the server — the device just PUTs to the returned URL,
 * so it needs no Vercel SDK (which can't bundle in React Native).
 *
 * Bearer-gated. 501s when Blob isn't configured (local/self-hosted), so
 * the app falls back to posting bytes through the function.
 */
const blobUpload: Handler = async (req) => {
  if (!isBearerAuthorized(req)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return Response.json(
      { error: "NotConfigured", message: "blob storage not configured" },
      { status: 501 },
    )
  }
  let body: { pathname?: string; contentType?: string }
  try {
    body = (await req.json()) as typeof body
  } catch {
    return Response.json({ error: "InvalidRequest" }, { status: 400 })
  }
  if (!body.pathname) {
    return Response.json(
      { error: "InvalidRequest", message: "pathname required" },
      { status: 400 },
    )
  }
  try {
    const signedToken = await issueSignedToken({
      operations: ["put"],
      pathname: body.pathname,
      validUntil: Date.now() + 60_000,
      maximumSizeInBytes: 500 * 1024 * 1024,
    })
    const { presignedUrl } = await presignUrl(signedToken, {
      operation: "put",
      pathname: body.pathname,
      access: "public",
      ...(body.contentType ? { contentType: body.contentType } : {}),
    })
    return Response.json({ uploadUrl: presignedUrl })
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 400 })
  }
}

const GET_HANDLERS: Record<string, Handler> = {
  providers,
}

const POST_HANDLERS: Record<string, Handler> = {
  "auth/pair": authPair,
  "blob/upload": blobUpload,
  "ingest/image": ingestImageHandler(runtime),
  "ingest/text": ingestTextHandler(runtime),
  "ingest/video": ingestVideoHandler(runtime),
  "ingest/wiggle": ingestWiggleHandler(runtime),
  "ingest/wiggle-frames": ingestWiggleFramesHandler(runtime),
  "ingest/wiggle-from-video": ingestWiggleFromVideoHandler(runtime),
  "ingest/wiggle-frames-from-video": ingestWiggleFramesFromVideoHandler(runtime),
}

/** Route an /api/awesum call by method + the joined path segments. */
export const handleAwesum = (
  method: "GET" | "POST",
  path: string,
  req: Request,
): Promise<Response> => {
  const handler = (method === "GET" ? GET_HANDLERS : POST_HANDLERS)[path]
  if (!handler) {
    return Promise.resolve(
      Response.json(
        { error: "NotFound", message: `unknown endpoint: ${path}` },
        { status: 404 },
      ),
    )
  }
  return handler(req)
}
