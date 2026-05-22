import { Schema } from "effect"
import { isValidDid } from "@atproto/syntax"

export const Did = Schema.String.pipe(
  Schema.filter((s) => isValidDid(s), {
    identifier: "Did",
    description: "ATProto DID, e.g. did:web:example.com",
  }),
  Schema.brand("Did"),
)
export type Did = typeof Did.Type
