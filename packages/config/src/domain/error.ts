import { Data } from "effect"

export class ConfigReadFailed extends Data.TaggedError("ConfigReadFailed")<{
  readonly cause: unknown
}> {}

export class ConfigWriteFailed extends Data.TaggedError("ConfigWriteFailed")<{
  readonly cause: unknown
}> {}

export class ConfigCryptoFailed extends Data.TaggedError("ConfigCryptoFailed")<{
  readonly op: "encrypt" | "decrypt"
  readonly cause: unknown
}> {}

export type ConfigError = ConfigReadFailed | ConfigWriteFailed | ConfigCryptoFailed
