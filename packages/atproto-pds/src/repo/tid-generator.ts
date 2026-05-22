import { Context, Effect, Layer, Ref, Schema } from "effect"
import { TID } from "@atproto/common-web"
import { Tid } from "@awesumgram/atproto-primitives/domain"

const make = Effect.gen(function* () {
  const lastRef = yield* Ref.make<TID | undefined>(undefined)

  const next = Effect.gen(function* () {
    const tid = yield* Ref.modify(lastRef, (prev) => {
      const t = TID.next(prev)
      return [t, t]
    })
    return Schema.decodeSync(Tid)(tid.toString())
  })

  return { next } as const
})

export class TidGenerator extends Context.Tag("@awesumgram/atproto-pds/TidGenerator")<
  TidGenerator,
  Effect.Effect.Success<typeof make>
>() {
  static readonly Live = Layer.effect(this, make)
}
