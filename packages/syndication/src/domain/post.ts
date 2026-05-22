import { Schema } from "effect"

export const PostId = Schema.String.pipe(Schema.brand("PostId"))
export type PostId = typeof PostId.Type

export const CanonicalUrl = Schema.String.pipe(Schema.brand("CanonicalUrl"))
export type CanonicalUrl = typeof CanonicalUrl.Type

/**
 * Normalised logo placement carried alongside media so a syndicator can
 * bake the brand logo into off-platform assets. Mirrors the
 * @awesumgram/image LogoPlacement shape (structurally compatible).
 */
export const LogoPlacement = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  widthFrac: Schema.Number,
  scale: Schema.Number,
  rotation: Schema.Number,
})
export type LogoPlacement = typeof LogoPlacement.Type

/**
 * Everything a local baker (X) needs to render the brand logo onto media:
 * where it sits (placement) plus where to fetch the logo art and how to
 * treat it. The art is a URL (not bytes) so the provider stays decoupled
 * from PDS storage.
 */
export const MediaBrand = Schema.Struct({
  placement: LogoPlacement,
  /** Public URL of the brand logo art (svg/png). */
  artUrl: Schema.String,
  artMimeType: Schema.String,
  /** height / width of the artwork. */
  aspect: Schema.Number,
  filter: Schema.Literal("wobble", "none"),
})
export type MediaBrand = typeof MediaBrand.Type

export class MediaAttachment extends Schema.Class<MediaAttachment>("MediaAttachment")({
  url: Schema.String,
  alt: Schema.optional(Schema.String),
  mimeType: Schema.String,
  /** Present ⇒ bake the brand logo into the asset before posting off-site. */
  brand: Schema.optional(MediaBrand),
  /**
   * Public URL serving a logo-baked version of this media. For providers
   * that fetch a URL rather than accepting bytes (Instagram), so the logo
   * is present without the provider doing the compositing.
   */
  brandedUrl: Schema.optional(Schema.String),
}) {}

export class SyndicatablePost extends Schema.Class<SyndicatablePost>("SyndicatablePost")({
  id: PostId,
  canonicalUrl: CanonicalUrl,
  content: Schema.String,
  media: Schema.Array(MediaAttachment),
  publishedAt: Schema.DateFromSelf,
}) {}
