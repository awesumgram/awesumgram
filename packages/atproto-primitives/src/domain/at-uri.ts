import { Schema } from "effect"
import { AtUri as AtprotoAtUri } from "@atproto/syntax"
import { Did } from "./did.js"
import { Nsid } from "./nsid.js"
import { Rkey } from "./rkey.js"

export class AtUri extends Schema.Class<AtUri>("AtUri")({
  authority: Did,
  collection: Nsid,
  rkey: Rkey,
}) {
  static parse(input: string): AtUri {
    const parsed = new AtprotoAtUri(input)
    return new AtUri({
      authority: Did.make(parsed.did),
      collection: Nsid.make(parsed.collectionSafe),
      rkey: Rkey.make(parsed.rkeySafe),
    })
  }

  toString(): string {
    return `at://${this.authority}/${this.collection}/${this.rkey}`
  }
}
