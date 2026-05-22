import { Schema } from "effect"

export const Position = Schema.Literal(
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
)
export type Position = typeof Position.Type

export class LogoConfig extends Schema.Class<LogoConfig>("LogoConfig")({
  /** Raw SVG markup. Animated SVGs flatten to one frame for static image output. */
  svg: Schema.String,
  /** Logo width in pixels in the overlay. */
  width: Schema.optionalWith(Schema.Number, { default: () => 64 }),
  /** Logo height in pixels in the overlay. */
  height: Schema.optionalWith(Schema.Number, { default: () => 64 }),
}) {}

export class BrandingConfig extends Schema.Class<BrandingConfig>("BrandingConfig")({
  /** Optional attribution text. */
  text: Schema.optional(Schema.String),
  /** Optional logo (raw SVG markup + dimensions). */
  logo: Schema.optional(LogoConfig),
  position: Schema.optionalWith(Position, { default: () => "bottom-right" as const }),
  fontSize: Schema.optionalWith(Schema.Number, { default: () => 24 }),
  color: Schema.optionalWith(Schema.String, { default: () => "#ffffff" }),
  opacity: Schema.optionalWith(Schema.Number, { default: () => 0.95 }),
}) {}
