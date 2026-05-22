import { Config, Context, Effect, Layer, Schema } from "effect"
import { Did, Handle } from "@awesumgram/atproto-primitives/domain"
import { Account } from "./domain/account.js"

const make = Effect.gen(function* () {
  const didStr = yield* Config.string("PDS_OWNER_DID")
  const handleStr = yield* Config.string("PDS_OWNER_HANDLE")
  const did = Schema.decodeSync(Did)(didStr)
  const handle = Schema.decodeSync(Handle)(handleStr)
  return new Account({ did, handle })
})

export class OwnerAccount extends Context.Tag("@awesumgram/atproto-identity/OwnerAccount")<
  OwnerAccount,
  Account
>() {
  static readonly Live = Layer.effect(this, make)
}
