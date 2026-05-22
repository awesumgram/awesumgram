import { Config, Context, Effect, Layer, Option, Redacted } from "effect"
import { Secp256k1Keypair } from "@atproto/crypto"

const make = Effect.gen(function* () {
  const privKeyOpt = yield* Config.redacted("PDS_PRIVATE_KEY").pipe(Config.option)

  if (Option.isSome(privKeyOpt)) {
    const hex = Redacted.value(privKeyOpt.value)
    const keypair = yield* Effect.promise(() =>
      Secp256k1Keypair.import(hex, { exportable: true }),
    )
    return { keypair, ephemeral: false } as const
  }

  yield* Effect.logWarning(
    "PDS_PRIVATE_KEY not set — using ephemeral keypair. The DID document will not be verifiable across restarts.",
  )
  const keypair = yield* Effect.promise(() => Secp256k1Keypair.create({ exportable: true }))
  return { keypair, ephemeral: true } as const
})

export class SigningKey extends Context.Tag("@awesumgram/atproto-identity/SigningKey")<
  SigningKey,
  Effect.Effect.Success<typeof make>
>() {
  static readonly Live = Layer.effect(this, make)
}
