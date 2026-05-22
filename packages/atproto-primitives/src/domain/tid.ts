import { Schema } from "effect"
import { isValidTid } from "@atproto/syntax"

export const Tid = Schema.String.pipe(
  Schema.filter((s) => isValidTid(s), {
    identifier: "Tid",
    description: "Timestamp Identifier (13-char base32)",
  }),
  Schema.brand("Tid"),
)
export type Tid = typeof Tid.Type
