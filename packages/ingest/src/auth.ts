import { Config, Context, Effect, Layer, Redacted } from "effect"
import { AuthFailed } from "./domain/error.js"

const constantTimeEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false
  let mismatch = 0
  for (let i = 0; i < a.length; i++) {
    mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return mismatch === 0
}

const make = Effect.gen(function* () {
  // Bearer secret for the package ingest HTTP handlers. Falls back to
  // ADMIN_SESSION_SECRET so a deployment needs only one signing secret —
  // set a distinct INGEST_SECRET only if you want to scope it separately.
  const secret = yield* Config.redacted("INGEST_SECRET").pipe(
    Config.orElse(() => Config.redacted("ADMIN_SESSION_SECRET")),
  )

  const verifyBearer = (authHeader: string | null): Effect.Effect<void, AuthFailed> => {
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return Effect.fail(
        new AuthFailed({ reason: "missing or malformed Authorization header" }),
      )
    }
    const token = authHeader.slice("Bearer ".length)
    const expected = Redacted.value(secret)
    if (!constantTimeEqual(token, expected)) {
      return Effect.fail(new AuthFailed({ reason: "invalid token" }))
    }
    return Effect.void
  }

  return { verifyBearer } as const
})

export class IngestAuth extends Context.Tag("@awesumgram/ingest/IngestAuth")<
  IngestAuth,
  Effect.Effect.Success<typeof make>
>() {
  static readonly Live = Layer.effect(this, make)
}
