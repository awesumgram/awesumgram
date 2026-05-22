import { Context, Effect } from "effect"
import type { Cid, RawCid } from "@atproto/lex-data"
import type { BlobReadFailed, BlobWriteFailed } from "../domain/error.js"

export interface StoredBlob {
  readonly bytes: Uint8Array
  readonly mimeType: string
  readonly size: number
}

export interface BlobStorageImpl {
  readonly putBlob: (
    bytes: Uint8Array,
    mimeType: string,
  ) => Effect.Effect<{ readonly cid: RawCid; readonly size: number }, BlobWriteFailed>
  readonly getBlob: (cid: Cid) => Effect.Effect<StoredBlob | null, BlobReadFailed>
  readonly hasBlob: (cid: Cid) => Effect.Effect<boolean, BlobReadFailed>
}

/**
 * Abstract blob storage. Multi-backend: sqlite (dev/small scale), S3/R2,
 * Vercel Blob, filesystem, etc. Adapters provide their own static `Live`
 * Layer targeting this Tag — no canonical default on the Tag itself.
 */
export class BlobStorage extends Context.Tag("@awesumgram/atproto-pds/BlobStorage")<
  BlobStorage,
  BlobStorageImpl
>() {}
