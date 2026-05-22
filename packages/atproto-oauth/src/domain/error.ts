import { Data } from "effect"

export class OAuthLoginFailed extends Data.TaggedError("OAuthLoginFailed")<{
  readonly cause: unknown
}> {}

export class OAuthCallbackFailed extends Data.TaggedError("OAuthCallbackFailed")<{
  readonly cause: unknown
}> {}

export class OAuthStoreFailed extends Data.TaggedError("OAuthStoreFailed")<{
  readonly op: string
  readonly cause: unknown
}> {}
