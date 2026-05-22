import { Schema } from "effect"
import { CID } from "multiformats/cid"

export const Cid = Schema.String.pipe(
  Schema.filter(
    (s) => {
      try {
        CID.parse(s)
        return true
      } catch {
        return false
      }
    },
    {
      identifier: "Cid",
      description: "Content Identifier (CIDv1, base32 string)",
    },
  ),
  Schema.brand("Cid"),
)
export type Cid = typeof Cid.Type
