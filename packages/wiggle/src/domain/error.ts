import { Data } from "effect"

export class WiggleFailed extends Data.TaggedError("WiggleFailed")<{
  readonly op: string
  readonly cause: unknown
}> {}
