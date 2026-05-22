import { Schema } from "effect"

export const ProviderId = Schema.String.pipe(Schema.brand("ProviderId"))
export type ProviderId = typeof ProviderId.Type

export const RemoteId = Schema.String.pipe(Schema.brand("RemoteId"))
export type RemoteId = typeof RemoteId.Type

export class SyndicationReceipt extends Schema.Class<SyndicationReceipt>("SyndicationReceipt")({
  provider: ProviderId,
  remoteId: RemoteId,
  remoteUrl: Schema.String,
  syndicatedAt: Schema.DateFromSelf,
}) {}
