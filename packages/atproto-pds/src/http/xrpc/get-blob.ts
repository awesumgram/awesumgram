import { Effect, type ManagedRuntime } from "effect"
import { parseCid } from "@atproto/lex-data"
import { BlobStorage } from "../../blob/storage.js"

/**
 * Next.js Route Handler factory for `com.atproto.sync.getBlob`.
 *
 * URL: GET /xrpc/com.atproto.sync.getBlob?did=<did>&cid=<cid>
 * (the `did` query is ignored for single-user PDS — always the owner)
 *
 * 200: raw blob bytes with the stored mimeType
 * 404: { error: "BlobNotFound" }
 */
export const xrpcGetBlobHandler =
  <R, E>(runtime: ManagedRuntime.ManagedRuntime<R | BlobStorage, E>) =>
  async (req: Request): Promise<Response> =>
    runtime.runPromise(
      Effect.gen(function* () {
        const url = new URL(req.url)
        const cidStr = url.searchParams.get("cid")
        if (!cidStr) {
          return Response.json(
            { error: "InvalidRequest", message: "missing cid" },
            { status: 400 },
          )
        }
        let cid
        try {
          cid = parseCid(cidStr)
        } catch {
          return Response.json(
            { error: "InvalidRequest", message: "malformed cid" },
            { status: 400 },
          )
        }

        const blobs = yield* BlobStorage
        const blob = yield* blobs.getBlob(cid)
        if (blob === null) {
          return Response.json(
            { error: "BlobNotFound", message: `blob ${cidStr} not found` },
            { status: 404 },
          )
        }

        const ab = blob.bytes.buffer.slice(
          blob.bytes.byteOffset,
          blob.bytes.byteOffset + blob.bytes.byteLength,
        ) as ArrayBuffer
        return new Response(ab, {
          status: 200,
          headers: {
            "Content-Type": blob.mimeType,
            "Content-Length": String(blob.size),
            "Cache-Control": "public, max-age=31536000, immutable",
          },
        })
      }).pipe(
        Effect.catchAll((cause) =>
          Effect.succeed(
            Response.json(
              { error: "InternalServerError", message: String(cause) },
              { status: 500 },
            ),
          ),
        ),
      ),
    )
