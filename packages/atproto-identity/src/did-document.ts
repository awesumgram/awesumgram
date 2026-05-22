import { Config, Context, Effect, Layer } from "effect"
import { formatMultikey } from "@atproto/crypto"
import { DidDocument, DidService, VerificationMethod } from "./domain/did-document.js"
import { OwnerAccount } from "./owner.js"
import { SigningKey } from "./signing-key.js"

const make = Effect.gen(function* () {
  const owner = yield* OwnerAccount
  const { keypair } = yield* SigningKey
  const endpoint = yield* Config.string("PDS_SERVICE_ENDPOINT")

  const build = Effect.sync(
    () =>
      new DidDocument({
        "@context": [
          "https://www.w3.org/ns/did/v1",
          "https://w3id.org/security/multikey/v1",
        ],
        id: owner.did,
        alsoKnownAs: [`at://${owner.handle}`],
        verificationMethod: [
          new VerificationMethod({
            id: `${owner.did}#atproto`,
            type: "Multikey",
            controller: owner.did,
            publicKeyMultibase: formatMultikey("ES256K", keypair.publicKeyBytes()),
          }),
        ],
        service: [
          new DidService({
            id: "#atproto_pds",
            type: "AtprotoPersonalDataServer",
            serviceEndpoint: endpoint,
          }),
        ],
      }),
  )

  return { build } as const
})

export class DidDocumentBuilder extends Context.Tag(
  "@awesumgram/atproto-identity/DidDocumentBuilder",
)<DidDocumentBuilder, Effect.Effect.Success<typeof make>>() {
  static readonly Live = Layer.effect(this, make).pipe(
    Layer.provide(SigningKey.Live),
    Layer.provide(OwnerAccount.Live),
  )
}
