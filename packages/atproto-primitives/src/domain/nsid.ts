import { Schema } from "effect"
import { isValidNsid } from "@atproto/syntax"

export const Nsid = Schema.String.pipe(
  Schema.filter((s) => isValidNsid(s), {
    identifier: "Nsid",
    description: "ATProto NSID, e.g. app.bsky.feed.post",
  }),
  Schema.brand("Nsid"),
)
export type Nsid = typeof Nsid.Type
