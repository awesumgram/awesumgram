import { Effect, type ManagedRuntime } from "effect"
import { OwnerAccount } from "@awesumgram/atproto-identity"
import { RepoStorage } from "../../repo/storage.js"

/**
 * Next.js Route Handler factory for `com.atproto.sync.listRepos`.
 *
 * URL: GET /xrpc/com.atproto.sync.listRepos[?limit=&cursor=]
 *
 * Single-user PDS — always returns at most one repo (the owner). limit and
 * cursor are accepted but ignored; the response omits `cursor` (no more
 * pages exist).
 *
 * 200: { repos: [{ did, head, rev, active }] }
 */
export const xrpcListReposHandler =
  <R, E>(runtime: ManagedRuntime.ManagedRuntime<R | RepoStorage | OwnerAccount, E>) =>
  async (_req: Request): Promise<Response> =>
    runtime.runPromise(
      Effect.gen(function* () {
        const storage = yield* RepoStorage
        const owner = yield* OwnerAccount
        const commit = yield* storage.getLatestCommit()
        if (!commit) {
          return Response.json({ repos: [] })
        }
        return Response.json({
          repos: [
            {
              did: owner.did,
              head: commit.cid.toString(),
              rev: commit.rev,
              active: true,
            },
          ],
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
