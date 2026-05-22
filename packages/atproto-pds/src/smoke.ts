import { Effect, Layer, Schema } from "effect"
import { Nsid, Rkey } from "@awesumgram/atproto-primitives/domain"
import { DidDocumentBuilder } from "@awesumgram/atproto-identity"
import { Repo } from "./repo/index.js"
import { BlobStorage } from "./blob/index.js"
import { LocalBlobStorage, LocalRepoStorage } from "./provider/local/index.js"

const postCollection = Schema.decodeSync(Nsid)("app.bsky.feed.post")
const profileCollection = Schema.decodeSync(Nsid)("app.bsky.actor.profile")
const profileRkey = Schema.decodeSync(Rkey)("self")

const program = Effect.gen(function* () {
  const repo = yield* Repo
  const blobs = yield* BlobStorage
  const didBuilder = yield* DidDocumentBuilder

  const didDoc = yield* didBuilder.build
  console.log("DID DOC ID:", didDoc.id)
  console.log("publicKeyMultibase:", didDoc.verificationMethod[0]?.publicKeyMultibase)
  console.log()

  const fakeImage = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
  const blobRef = yield* blobs.putBlob(fakeImage, "image/png")
  console.log("BLOB PUT:", blobRef.cid.toString(), `(${blobRef.size} bytes)`)

  const exists = yield* blobs.hasBlob(blobRef.cid)
  console.log("BLOB HAS:", exists)

  const fetched = yield* blobs.getBlob(blobRef.cid)
  console.log("BLOB GET:", fetched?.bytes.length, "bytes,", fetched?.mimeType)
  console.log()

  yield* repo.putRecord({
    collection: profileCollection,
    rkey: profileRkey,
    record: {
      $type: "app.bsky.actor.profile",
      displayName: "Austin",
      avatar: {
        $type: "blob",
        ref: { $link: blobRef.cid.toString() },
        mimeType: "image/png",
        size: blobRef.size,
      },
    },
  })
  const profile = yield* repo.getRecord({ collection: profileCollection, rkey: profileRkey })
  console.log("PROFILE WITH AVATAR:", JSON.stringify(profile))

  yield* repo.createRecord({
    collection: postCollection,
    record: { $type: "app.bsky.feed.post", text: "hello", createdAt: new Date().toISOString() },
  })
  const posts = yield* repo.listRecords({ collection: postCollection })
  console.log(`LIST(${postCollection}): ${posts.length} record(s)`)
})

// Repo (in-memory sqlite) + filesystem-backed blobs.
const layer = Layer.mergeAll(Repo.Live, LocalBlobStorage.Live, DidDocumentBuilder.Live).pipe(
  Layer.provide(LocalRepoStorage.Live),
)

await Effect.runPromise(program.pipe(Effect.provide(layer)))
