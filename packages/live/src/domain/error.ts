import { Data } from "effect"

export class LiveFailed extends Data.TaggedError("LiveFailed")<{
  readonly op: string
  readonly cause: unknown
}> {}
