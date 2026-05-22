import { Data } from "effect"
import type { ProviderId } from "./receipt.js"

export class SyndicationRejected extends Data.TaggedError("SyndicationRejected")<{
  readonly provider: ProviderId
  readonly reason: string
}> {
  // Surface provider + reason as the Error message so Cause.pretty / logs
  // show WHY it failed instead of the generic "An error has occurred".
  override get message(): string {
    return `[${this.provider}] ${this.reason}`
  }
}

export class SyndicationTransportError extends Data.TaggedError("SyndicationTransportError")<{
  readonly provider: ProviderId
  readonly cause: unknown
}> {
  override get message(): string {
    return `[${this.provider}] transport error: ${String(this.cause)}`
  }
}

export type SyndicationError = SyndicationRejected | SyndicationTransportError
