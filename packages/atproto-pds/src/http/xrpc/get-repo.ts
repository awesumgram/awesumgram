import { Effect, type ManagedRuntime } from "effect"
import { getFullRepo } from "@atproto/repo"
import { EffectBlockstore, RepoStorage } from "../../repo/storage.js"

/**
 * Next.js Route Handler factory for `com.atproto.sync.getRepo`.
 *
 * URL: GET /xrpc/com.atproto.sync.getRepo?did=<did>[&since=<rev>]
 * (the `did` query is ignored for single-user PDS — always the owner;
 * `since` is ignored for v1 — always returns the full repo)
 *
 * 200: application/vnd.ipld.car (streaming CAR bytes)
 * 404: { error: "RepoNotFound" } when no commit exists yet
 *
 * Lets external AppViews (Bluesky etc.) pull-index our records without
 * needing the firehose / subscribeRepos.
 */
export const xrpcGetRepoHandler =
  <R, E>(runtime: ManagedRuntime.ManagedRuntime<R | RepoStorage, E>) =>
  async (_req: Request): Promise<Response> => {
    const result = await runtime.runPromise(
      Effect.gen(function* () {
        const storage = yield* RepoStorage
        const root = yield* storage.getRoot()
        if (!root) return { kind: "no-root" as const }
        const blockstore = new EffectBlockstore(storage)
        return { kind: "ok" as const, iter: getFullRepo(blockstore, root) }
      }),
    )

    if (result.kind === "no-root") {
      return Response.json(
        { error: "RepoNotFound", message: "repo has no commits yet" },
        { status: 404 },
      )
    }

    const iterator = result.iter[Symbol.asyncIterator]()
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { done, value } = await iterator.next()
          if (done) controller.close()
          else controller.enqueue(value)
        } catch (e) {
          controller.error(e)
        }
      },
      async cancel() {
        await iterator.return?.()
      },
    })

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.ipld.car",
        "Cache-Control": "no-store",
      },
    })
  }
