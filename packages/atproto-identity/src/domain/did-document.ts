import { Schema } from "effect"
import { Did } from "@awesumgram/atproto-primitives/domain"

export class VerificationMethod extends Schema.Class<VerificationMethod>("VerificationMethod")({
  id: Schema.String,
  type: Schema.Literal("Multikey"),
  controller: Did,
  publicKeyMultibase: Schema.String,
}) {}

export class DidService extends Schema.Class<DidService>("DidService")({
  id: Schema.String,
  type: Schema.String,
  serviceEndpoint: Schema.String,
}) {}

export class DidDocument extends Schema.Class<DidDocument>("DidDocument")({
  "@context": Schema.Array(Schema.String),
  id: Did,
  alsoKnownAs: Schema.Array(Schema.String),
  verificationMethod: Schema.Array(VerificationMethod),
  service: Schema.Array(DidService),
}) {}
