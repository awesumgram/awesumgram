import { Context, Effect, Layer, Schema } from "effect"
import { Nsid } from "@awesumgram/atproto-primitives/domain"
import { Repo } from "@awesumgram/atproto-pds"
import { IngestFailed } from "./domain/error.js"

const POST_COLLECTION = Schema.decodeSync(Nsid)("app.bsky.feed.post")

const make = Effect.gen(function* () {
  const repo = yield* Repo

  const ingestText = (input: { text: string }) =>
    Effect.gen(function* () {
      if (input.text.length === 0) {
        return yield* Effect.fail(
          new IngestFailed({ op: "ingestText", cause: new Error("text is empty") }),
        )
      }
      const result = yield* repo.createRecord({
        collection: POST_COLLECTION,
        record: {
          $type: "app.bsky.feed.post",
          text: input.text,
          createdAt: new Date().toISOString(),
        },
      })
      return { uri: result.uri, rkey: result.rkey }
    }).pipe(Effect.mapError((cause) => new IngestFailed({ op: "ingestText", cause })))

  return { ingestText } as const
})

export class TextIngest extends Context.Tag("@awesumgram/ingest/TextIngest")<
  TextIngest,
  Effect.Effect.Success<typeof make>
>() {
  static readonly Live = Layer.effect(this, make)
}
