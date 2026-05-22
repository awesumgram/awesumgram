import { Effect, ParseResult, Schema, type ManagedRuntime } from "effect"
import { Nsid, Rkey } from "@awesumgram/atproto-primitives/domain"
import { OwnerAccount } from "@awesumgram/atproto-identity"
import { Repo } from "../../repo/index.js"

/**
 * Next.js Route Handler factory for `com.atproto.repo.getRecord`.
 *
 * URL: GET /xrpc/com.atproto.repo.getRecord?repo=<did>&collection=<nsid>&rkey=<rkey>
 * (the `repo` query is ignored for single-user PDS — always the owner)
 *
 * 200: { uri, value }
 * 400: { error: "InvalidRequest", message }
 * 404: { error: "RecordNotFound", message }
 */
export const xrpcGetRecordHandler =
  <R, E>(runtime: ManagedRuntime.ManagedRuntime<R | Repo | OwnerAccount, E>) =>
  async (req: Request): Promise<Response> =>
    runtime.runPromise(
      Effect.gen(function* () {
        const url = new URL(req.url)
        const collectionStr = url.searchParams.get("collection")
        const rkeyStr = url.searchParams.get("rkey")
        if (!collectionStr || !rkeyStr) {
          return Response.json(
            { error: "InvalidRequest", message: "missing collection or rkey" },
            { status: 400 },
          )
        }
        const collection = yield* Schema.decode(Nsid)(collectionStr)
        const rkey = yield* Schema.decode(Rkey)(rkeyStr)

        const repo = yield* Repo
        const owner = yield* OwnerAccount
        const value = yield* repo.getRecord({ collection, rkey })

        if (value === null) {
          return Response.json(
            { error: "RecordNotFound", message: `${collection}/${rkey} not found` },
            { status: 404 },
          )
        }
        return Response.json({
          uri: `at://${owner.did}/${collection}/${rkey}`,
          value,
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
