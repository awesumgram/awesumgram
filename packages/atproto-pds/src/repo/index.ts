import { Context, Effect, Layer, Schema } from "effect"
import { Repo as AtprotoRepo, WriteOpAction } from "@atproto/repo"
import type { LexMap } from "@atproto/lex-data"
import { AtUri, Rkey, type Nsid } from "@awesumgram/atproto-primitives/domain"
import { OwnerAccount, SigningKey } from "@awesumgram/atproto-identity"
import { RepoError } from "../domain/error.js"
import { EffectBlockstore, RepoStorage } from "./storage.js"
import { TidGenerator } from "./tid-generator.js"

export * from "./storage.js"
export * from "./tid-generator.js"

export type RecordValue = Record<string, unknown>

const make = Effect.gen(function* () {
  const storage = yield* RepoStorage
  const { keypair } = yield* SigningKey
  const owner = yield* OwnerAccount
  const tidGen = yield* TidGenerator
  const blockstore = new EffectBlockstore(storage)

  const loadOrCreate = Effect.gen(function* () {
    const root = yield* storage.getRoot()
    if (root) {
      return yield* Effect.tryPromise({
        try: () => AtprotoRepo.load(blockstore, root),
        catch: (cause) => new RepoError({ op: "load", cause }),
      })
    }
    return yield* Effect.tryPromise({
      try: () => AtprotoRepo.create(blockstore, owner.did, keypair),
      catch: (cause) => new RepoError({ op: "create", cause }),
    })
  })

  const loadReadable = Effect.gen(function* () {
    const root = yield* storage.getRoot()
    if (!root) return null
    return yield* Effect.tryPromise({
      try: () => AtprotoRepo.load(blockstore, root),
      catch: (cause) => new RepoError({ op: "loadReadable", cause }),
    })
  })

  const uriFor = (collection: Nsid, rkey: Rkey): AtUri =>
    new AtUri({ authority: owner.did, collection, rkey })

  return {
    createRecord: (params: { collection: Nsid; rkey?: Rkey; record: RecordValue }) =>
      Effect.gen(function* () {
        const repo = yield* loadOrCreate
        const rkey =
          params.rkey ?? Schema.decodeSync(Rkey)(yield* tidGen.next)
        yield* Effect.tryPromise({
          try: () =>
            repo.applyWrites(
              {
                action: WriteOpAction.Create,
                collection: params.collection,
                rkey,
                record: params.record as LexMap,
              },
              keypair,
            ),
          catch: (cause) => new RepoError({ op: "createRecord", cause }),
        })
        return { uri: uriFor(params.collection, rkey), rkey }
      }),

    putRecord: (params: { collection: Nsid; rkey: Rkey; record: RecordValue }) =>
      Effect.gen(function* () {
        const repo = yield* loadOrCreate
        const existing = yield* Effect.tryPromise({
          try: () => repo.getRecord(params.collection, params.rkey),
          catch: (cause) => new RepoError({ op: "putRecord.lookup", cause }),
        })
        const action = existing == null ? WriteOpAction.Create : WriteOpAction.Update
        yield* Effect.tryPromise({
          try: () =>
            repo.applyWrites(
              {
                action,
                collection: params.collection,
                rkey: params.rkey,
                record: params.record as LexMap,
              },
              keypair,
            ),
          catch: (cause) => new RepoError({ op: "putRecord", cause }),
        })
        return { uri: uriFor(params.collection, params.rkey) }
      }),

    deleteRecord: (params: { collection: Nsid; rkey: Rkey }) =>
      Effect.gen(function* () {
        const repo = yield* loadOrCreate
        yield* Effect.tryPromise({
          try: () =>
            repo.applyWrites(
              {
                action: WriteOpAction.Delete,
                collection: params.collection,
                rkey: params.rkey,
              },
              keypair,
            ),
          catch: (cause) => new RepoError({ op: "deleteRecord", cause }),
        })
      }),

    getRecord: (params: { collection: Nsid; rkey: Rkey }) =>
      Effect.gen(function* () {
        const repo = yield* loadReadable
        if (!repo) return null
        return yield* Effect.tryPromise({
          try: () => repo.getRecord(params.collection, params.rkey),
          catch: (cause) => new RepoError({ op: "getRecord", cause }),
        })
      }),

    listRecords: (params: {
      collection: Nsid
      /** Max records to return. Atproto caps at 100; we default to 50. */
      limit?: number
      /** Pagination cursor — the rkey of the last record from the previous page. */
      cursor?: string
      /** Sort order. `"desc"` (default) = newest first (TID lexically descending). */
      reverse?: boolean
    }) =>
      Effect.gen(function* () {
        const repo = yield* loadReadable
        if (!repo) {
          return {
            records: [] as ReadonlyArray<{ rkey: Rkey; record: unknown }>,
            cursor: undefined as string | undefined,
          }
        }
        const limit = Math.max(1, Math.min(params.limit ?? 50, 100))
        const reverse = params.reverse ?? true
        const contents = yield* Effect.tryPromise({
          try: () => repo.getContents(),
          catch: (cause) => new RepoError({ op: "listRecords", cause }),
        })
        const bucket = contents[params.collection] ?? {}
        const all = Object.entries(bucket).sort((a, b) =>
          reverse ? b[0].localeCompare(a[0]) : a[0].localeCompare(b[0]),
        )
        let start = 0
        if (params.cursor) {
          const idx = all.findIndex(([rkey]) => rkey === params.cursor)
          start = idx >= 0 ? idx + 1 : 0
        }
        const page = all.slice(start, start + limit)
        const lastRkey = page.length > 0 ? page[page.length - 1]![0] : undefined
        const nextCursor =
          page.length === limit && lastRkey != null && start + limit < all.length
            ? lastRkey
            : undefined
        return {
          records: page.map(([rkey, record]) => ({
            rkey: Schema.decodeSync(Rkey)(rkey),
            record,
          })),
          cursor: nextCursor,
        }
      }),
  } as const
})

export class Repo extends Context.Tag("@awesumgram/atproto-pds/Repo")<
  Repo,
  Effect.Effect.Success<typeof make>
>() {
  static readonly Live = Layer.effect(this, make).pipe(
    Layer.provide(SigningKey.Live),
    Layer.provide(OwnerAccount.Live),
    Layer.provide(TidGenerator.Live),
  )
}
