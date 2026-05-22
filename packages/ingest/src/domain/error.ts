import { Data } from "effect"

export class IngestFailed extends Data.TaggedError("IngestFailed")<{
  readonly op: string
  readonly cause: unknown
}> {}

export class AuthFailed extends Data.TaggedError("AuthFailed")<{
  readonly reason: string
}> {}
