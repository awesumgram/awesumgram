import { Effect, ParseResult, Schema, type ManagedRuntime } from "effect"
import { Nsid } from "@awesumgram/atproto-primitives/domain"
import { OwnerAccount } from "@awesumgram/atproto-identity"
import { Repo } from "../../repo/index.js"

/**
 * Next.js Route Handler factory for `com.atproto.repo.listRecords`.
 *
 * URL: GET /xrpc/com.atproto.repo.listRecords?repo=<did>&collection=<nsid>
 *      [&limit=<n>] [&cursor=<rkey>] [&reverse=true|false]
 *
 * 200: { records: [{ uri, value }], cursor? }
 *
 * `reverse=true` (default) returns newest first; pass `reverse=false` for
 * chronological order.
 */
export const xrpcListRecordsHandler =
  <R, E>(runtime: ManagedRuntime.ManagedRuntime<R | Repo | OwnerAccount, E>) =>
  async (req: Request): Promise<Response> =>
    runtime.runPromise(
      Effect.gen(function* () {
        const url = new URL(req.url)
        const collectionStr = url.searchParams.get("collection")
        if (!collectionStr) {
          return Response.json(
            { error: "InvalidRequest", message: "missing collection" },
            { status: 400 },
          )
        }
        const collection = yield* Schema.decode(Nsid)(collectionStr)

        const limitParam = url.searchParams.get("limit")
        const limit = limitParam ? Number(limitParam) : undefined
        const cursor = url.searchParams.get("cursor") ?? undefined
        const reverseParam = url.searchParams.get("reverse")
        const reverse = reverseParam == null ? undefined : reverseParam !== "false"

        const repo = yield* Repo
        const owner = yield* OwnerAccount
        const result = yield* repo.listRecords({ collection, limit, cursor, reverse })

        return Response.json({
          records: result.records.map((r) => ({
            uri: `at://${owner.did}/${collection}/${r.rkey}`,
            value: r.record,
          })),
          ...(result.cursor ? { cursor: result.cursor } : {}),
        })
      }).pipe(
        Effect.catchTag("ParseError", (e: ParseResult.ParseError) =>
          Effect.succeed(
            Response.json({ error: "InvalidRequest", message: e.message }, { status: 400 }),
          ),
        ),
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
