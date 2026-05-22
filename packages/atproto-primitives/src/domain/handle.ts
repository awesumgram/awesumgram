import { Schema } from "effect"
import { isValidHandle } from "@atproto/syntax"

export const Handle = Schema.String.pipe(
  Schema.filter((s) => isValidHandle(s), {
    identifier: "Handle",
    description: "ATProto handle, e.g. alice.example.com",
  }),
  Schema.brand("Handle"),
)
export type Handle = typeof Handle.Type
