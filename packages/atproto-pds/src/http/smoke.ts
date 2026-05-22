import { Effect, Layer, ManagedRuntime, Schema } from "effect"
import { Nsid, Rkey } from "@awesumgram/atproto-primitives/domain"
import { DidDocumentBuilder, OwnerAccount } from "@awesumgram/atproto-identity"
import { Repo } from "../repo/index.js"
import { RepoStorage } from "../repo/storage.js"
import { BlobStorage } from "../blob/storage.js"
import { LocalSqlite, LocalBlobStorage } from "../provider/local/index.js"
import { didWebHandler } from "./did-web.js"
import {
  xrpcGetBlobHandler,
  xrpcGetRecordHandler,
  xrpcListRecordsHandler,
} from "./xrpc/index.js"

const layer = Layer.mergeAll(
  Repo.Live,
  LocalBlobStorage.Live,
  DidDocumentBuilder.Live,
  OwnerAccount.Live,
).pipe(Layer.provide(RepoStorage.Live), Layer.provide(LocalSqlite.Live))

const runtime = ManagedRuntime.make(layer)

const collection = Schema.decodeSync(Nsid)("app.bsky.feed.post")
const rkey = Schema.decodeSync(Rkey)("3jzfcijpj2z2a")

// Seed: write a record + a blob so the read handlers have something to return.
const seeded = await runtime.runPromise(
  Effect.gen(function* () {
    const repo = yield* Repo
    const blobs = yield* BlobStorage
    const blob = yield* blobs.putBlob(new Uint8Array([1, 2, 3, 4, 5]), "image/png")
    yield* repo.putRecord({
      collection,
      rkey,
      record: {
        $type: "app.bsky.feed.post",
        text: "seeded for xrpc smoke",
        createdAt: new Date().toISOString(),
      },
    })
    return { blobCid: blob.cid }
  }),
)

const dwGET = didWebHandler(runtime)
const getRecGET = xrpcGetRecordHandler(runtime)
const listRecGET = xrpcListRecordsHandler(runtime)
const getBlobGET = xrpcGetBlobHandler(runtime)

console.log("=== did:web ===")
const dwRes = await dwGET(new Request("http://localhost/.well-known/did.json"))
console.log(dwRes.status, "id =", (await dwRes.json()).id)

console.log("\n=== getRecord ===")
const grRes = await getRecGET(
  new Request(
    `http://localhost/xrpc/com.atproto.repo.getRecord?collection=${collection}&rkey=${rkey}`,
  ),
)
console.log(grRes.status, await grRes.json())

console.log("\n=== getRecord (missing) ===")
const grMiss = await getRecGET(
  new Request(
    `http://localhost/xrpc/com.atproto.repo.getRecord?collection=${collection}&rkey=3doesnotexist`,
  ),
)
console.log(grMiss.status, await grMiss.json())

console.log("\n=== listRecords ===")
const lrRes = await listRecGET(
  new Request(`http://localhost/xrpc/com.atproto.repo.listRecords?collection=${collection}`),
)
console.log(lrRes.status, await lrRes.json())

console.log("\n=== getBlob ===")
const gbRes = await getBlobGET(
  new Request(`http://localhost/xrpc/com.atproto.sync.getBlob?cid=${seeded.blobCid}`),
)
console.log(
  gbRes.status,
  gbRes.headers.get("content-type"),
  "len:",
  gbRes.headers.get("content-length"),
)

console.log("\n=== getBlob (missing) ===")
const gbMiss = await getBlobGET(
  new Request("http://localhost/xrpc/com.atproto.sync.getBlob?cid=bafkrei0000000000000000000000000000000000000000000000000000"),
)
console.log(gbMiss.status, await gbMiss.json())

await runtime.dispose()
