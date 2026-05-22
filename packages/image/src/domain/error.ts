import { Data } from "effect"

export class ImageProcessFailed extends Data.TaggedError("ImageProcessFailed")<{
  readonly op: string
  readonly cause: unknown
}> {}
