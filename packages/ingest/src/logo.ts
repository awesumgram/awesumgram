/**
 * Animated-logo placement. The native app bakes stickers/text/drawing
 * into the media on-device, but the logo is the one overlay rendered
 * LIVE by the site (so it can animate), so its placement travels as
 * metadata on the record instead of pixels. Position is normalised to
 * [0,1] against the media box; scale multiplies the base size; rotation
 * is radians (clockwise positive). Stored under the custom record key
 * `com.awesumgram.logo` — bsky-compat clients ignore it, the awesumgram
 * site reads it to position the animated mark.
 */
export interface LogoPlacement {
  readonly x: number
  readonly y: number
  readonly size: number
  readonly scale: number
  readonly rotation: number
}

export const LOGO_RECORD_KEY = "com.awesumgram.logo"

/**
 * Build the logo record field. The placement is stored as a JSON STRING,
 * not an object — the AT Data Model (DAG-CBOR) forbids non-integer
 * numbers, and the placement is all floats (normalized x/y, scale,
 * rotation). The site JSON.parses it back when rendering the logo.
 */
export const logoField = (logo?: unknown): Record<string, string> =>
  logo ? { [LOGO_RECORD_KEY]: JSON.stringify(logo) } : {}

const isFiniteNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v)

/**
 * Parse the `logo` form field (a JSON string from the app) into a
 * validated LogoPlacement, or undefined if absent/malformed. Tolerant by
 * design: a bad logo blob must never fail the whole post, so we just drop
 * it rather than throw.
 */
export const parseLogoPlacement = (raw: unknown): LogoPlacement | undefined => {
  if (typeof raw !== "string" || raw.length === 0) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (typeof parsed !== "object" || parsed === null) return undefined
  const o = parsed as Record<string, unknown>
  if (
    !isFiniteNumber(o.x) ||
    !isFiniteNumber(o.y) ||
    !isFiniteNumber(o.size) ||
    !isFiniteNumber(o.scale) ||
    !isFiniteNumber(o.rotation)
  ) {
    return undefined
  }
  return { x: o.x, y: o.y, size: o.size, scale: o.scale, rotation: o.rotation }
}
