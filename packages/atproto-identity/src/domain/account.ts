import { Schema } from "effect"
import { Did, Handle } from "@awesumgram/atproto-primitives/domain"

export class Account extends Schema.Class<Account>("Account")({
  did: Did,
  handle: Handle,
}) {}
