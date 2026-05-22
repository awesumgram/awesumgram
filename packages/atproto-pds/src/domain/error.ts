import { Data } from "effect"

export class BlockReadFailed extends Data.TaggedError("BlockReadFailed")<{
  readonly cause: unknown
}> {}

export class BlockWriteFailed extends Data.TaggedError("BlockWriteFailed")<{
  readonly cause: unknown
}> {}

export class RootReadFailed extends Data.TaggedError("RootReadFailed")<{
  readonly cause: unknown
}> {}

export class RootWriteFailed extends Data.TaggedError("RootWriteFailed")<{
  readonly cause: unknown
}> {}

export class CommitApplyFailed extends Data.TaggedError("CommitApplyFailed")<{
  readonly cause: unknown
}> {}

export type StorageError =
  | BlockReadFailed
  | BlockWriteFailed
  | RootReadFailed
  | RootWriteFailed
  | CommitApplyFailed

export class BlobReadFailed extends Data.TaggedError("BlobReadFailed")<{
  readonly cause: unknown
}> {}

export class BlobWriteFailed extends Data.TaggedError("BlobWriteFailed")<{
  readonly cause: unknown
}> {}

export type BlobStorageError = BlobReadFailed | BlobWriteFailed

export class RepoError extends Data.TaggedError("RepoError")<{
  readonly op: string
  readonly cause: unknown
}> {}
