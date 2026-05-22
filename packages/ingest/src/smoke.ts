import { Layer, ManagedRuntime } from "effect"
import sharp from "sharp"
import { Repo, RepoStorage } from "@awesumgram/atproto-pds"
import { LocalBlobStorage, LocalSqlite } from "@awesumgram/atproto-pds/provider/local"
import { IngestAuth, Ingest } from "./index.js"
import { ingestImageHandler } from "./http/image-handler.js"

const services = Layer.mergeAll(Repo.Live, LocalBlobStorage.Live, IngestAuth.Live).pipe(
  Layer.provide(RepoStorage.Live),
  Layer.provide(LocalSqlite.Live),
)
const layer = Ingest.Live.pipe(Layer.provideMerge(services))

const runtime = ManagedRuntime.make(layer)
const POST = ingestImageHandler(runtime)

const sourceBuf = await sharp({
  create: { width: 600, height: 400, channels: 3, background: { r: 220, g: 120, b: 80 } },
})
  .jpeg({ quality: 80 })
  .toBuffer()
const sourceAb = sourceBuf.buffer.slice(
  sourceBuf.byteOffset,
  sourceBuf.byteOffset + sourceBuf.byteLength,
) as ArrayBuffer

// 1) unauthorized
const unauth = await POST(
  new Request("http://localhost/api/ingest/image?caption=sunset", {
    method: "POST",
    headers: { "content-type": "image/jpeg" },
    body: sourceAb,
  }),
)
console.log("UNAUTH:", unauth.status, await unauth.json())

// 2) authorized
const ok = await POST(
  new Request("http://localhost/api/ingest/image?caption=sunset", {
    method: "POST",
    headers: {
      "content-type": "image/jpeg",
      authorization: "Bearer top-secret",
    },
    body: sourceAb,
  }),
)
console.log("OK:", ok.status)
const body = (await ok.json()) as {
  uri: string
  rkey: string
  blobCid: string
  mimeType: string
  size: number
  placeholderDataUri: string
}
console.log("  uri:", body.uri)
console.log("  rkey:", body.rkey)
console.log("  blobCid:", body.blobCid)
console.log("  mimeType:", body.mimeType, "size:", body.size)
console.log("  placeholder:", body.placeholderDataUri.slice(0, 60), "…")

await runtime.dispose()
