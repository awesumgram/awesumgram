import { Effect, type ManagedRuntime } from "effect"
import { RepoStorage } from "../../repo/storage.js"

/**
 * Next.js Route Handler factory for `com.atproto.sync.getLatestCommit`.
 *
 * URL: GET /xrpc/com.atproto.sync.getLatestCommit?did=<did>
 *  (the `did` query is ignored for single-user PDS — always the owner)
 *
 * 200: { cid, rev }
 * 404: { error: "RepoNotFound" }
 *
 * Cheap poll target for relays / AppViews — they call this to check if
 * there's anything new since their last cursor before fetching getRepo.
 */
export const xrpcGetLatestCommitHandler =
  <R, E>(runtime: ManagedRuntime.ManagedRuntime<R | RepoStorage, E>) =>
  async (_req: Request): Promise<Response> =>
    runtime.runPromise(
      Effect.gen(function* () {
        const storage = yield* RepoStorage
        const commit = yield* storage.getLatestCommit()
        if (!commit) {
          return Response.json(
            { error: "RepoNotFound", message: "repo has no commits yet" },
            { status: 404 },
          )
        }
        return Response.json({
          cid: commit.cid.toString(),
          rev: commit.rev,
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
