import { Effect, type ManagedRuntime } from "effect"
import { AuthFailed, IngestFailed } from "../domain/error.js"
import { IngestAuth } from "../auth.js"
import { TextIngest } from "../text-ingest.js"

/**
 * Factory for the POST text-ingest Next.js Route Handler.
 *
 *   POST /api/ingest/text
 *   Authorization: Bearer <INGEST_SECRET>
 *   Content-Type: application/json
 *   Body: { "text": "..." }
 *
 * Response (200): { uri, rkey }
 */
export const ingestTextHandler =
  <R, E>(runtime: ManagedRuntime.ManagedRuntime<R | TextIngest | IngestAuth, E>) =>
  async (req: Request): Promise<Response> =>
    runtime.runPromise(
      Effect.gen(function* () {
        const auth = yield* IngestAuth
        yield* auth.verifyBearer(req.headers.get("authorization"))

        const body = yield* Effect.tryPromise({
          try: () => req.json() as Promise<{ text?: unknown }>,
          catch: (cause) => new IngestFailed({ op: "parseBody", cause }),
        })
        if (typeof body.text !== "string") {
          return Response.json(
            { error: "InvalidRequest", message: "body must be { text: string }" },
            { status: 400 },
          )
        }

        const ingest = yield* TextIngest
        const result = yield* ingest.ingestText({ text: body.text })

        return Response.json({
          uri: result.uri.toString(),
          rkey: result.rkey,
        })
      }).pipe(
        Effect.catchTag("AuthFailed", (e: AuthFailed) =>
          Effect.succeed(Response.json({ error: e.reason }, { status: 401 })),
        ),
        Effect.catchTag("IngestFailed", (e: IngestFailed) =>
          Effect.succeed(
            Response.json({ error: `ingest failed (${e.op})` }, { status: 500 }),
          ),
        ),
      ),
    )
