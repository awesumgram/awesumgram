import { Schema } from "effect"
import { isValidRecordKey } from "@atproto/syntax"

export const Rkey = Schema.String.pipe(
  Schema.filter((s) => isValidRecordKey(s), {
    identifier: "Rkey",
    description: "Record key (TID or other allowed key)",
  }),
  Schema.brand("Rkey"),
)
export type Rkey = typeof Rkey.Type
