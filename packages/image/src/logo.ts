import { Buffer } from "node:buffer"
import { Resvg } from "@resvg/resvg-js"
import sharp from "sharp"

/**
 * Named overlay filter presets. The logo can be baked with a visual
 * treatment; "wobble" is the turbulence/displacement jitter, "none" is a
 * clean overlay. Baked for now — a future config can let users pick.
 */
export type LogoFilter = "wobble" | "none"

/**
 * The brand logo art to bake — supplied by the deployment's config (a
 * user-uploaded SVG or PNG), NOT hardcoded. `aspect` is height/width of
 * the artwork so the overlay isn't distorted.
 */
export interface LogoArt {
  readonly bytes: Uint8Array
  /** image/svg+xml or image/png. */
  readonly mimeType: string
  /** height / width of the artwork. */
  readonly aspect: number
  /** Visual treatment; defaults to "wobble". */
  readonly filter?: LogoFilter
}

// The logo is rendered in a fixed normalized coordinate space so the
// filter (frequency + displacement) looks the same regardless of the
// output pixel size; resvg scales it to the requested width.
const NORM_W = 1000
const PAD = 60 // breathing room (units) so displacement isn't clipped

const filterDefs = (filter: LogoFilter, seed: number): string => {
  if (filter === "none") return ""
  // Frequency + displacement tuned in the 1000-unit space to read as a
  // lively hand-jitter wobble.
  return `<defs><filter id="lf" x="-25%" y="-25%" width="150%" height="150%">
    <feTurbulence type="fractalNoise" baseFrequency="0.007 0.007" numOctaves="2" seed="${seed}" result="n"/>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="34" xChannelSelector="R" yChannelSelector="G"/>
  </filter></defs>`
}

const logoSvg = (art: LogoArt, seed: number): string => {
  const filter = art.filter ?? "wobble"
  const nh = Math.round(NORM_W * art.aspect)
  const b64 = Buffer.from(art.bytes).toString("base64")
  const href = `data:${art.mimeType};base64,${b64}`
  const inner = `<image href="${href}" x="0" y="0" width="${NORM_W}" height="${nh}" preserveAspectRatio="xMidYMid meet"/>`
  const body =
    filter === "none" ? inner : `<g filter="url(#lf)">${inner}</g>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-PAD} ${-PAD} ${NORM_W + PAD * 2} ${nh + PAD * 2}">${filterDefs(
    filter,
    seed,
  )}${body}</svg>`
}

/** Intrinsic pixel dimensions of an image (svg/png) — for storing aspect. */
export const imageDimensions = async (
  bytes: Uint8Array,
): Promise<{ width: number; height: number }> => {
  const m = await sharp(Buffer.from(bytes)).metadata()
  return { width: m.width ?? 1, height: m.height ?? 1 }
}

export interface LogoFrameOptions {
  readonly logo: LogoArt
  /** Target width of the logo artwork in px. */
  readonly markWidth: number
  /** Wobble seed (1..999). Same seed ⇒ same wobble. */
  readonly seed?: number
}

/**
 * Render one logo frame to a transparent PNG. Padded (so the wobble has
 * room) with the artwork centered, so callers position by the PNG center.
 */
export const renderLogoFrame = (opts: LogoFrameOptions): Uint8Array => {
  const vbW = NORM_W + PAD * 2
  const renderWidth = Math.max(1, Math.round((opts.markWidth * vbW) / NORM_W))
  const png = new Resvg(logoSvg(opts.logo, opts.seed ?? 1), {
    fitTo: { mode: "width", value: renderWidth },
    background: "rgba(0,0,0,0)",
  })
    .render()
    .asPng()
  return new Uint8Array(png.buffer, png.byteOffset, png.byteLength)
}

/**
 * N logo frames with distinct seeds → the wobble loop. Turbulence at
 * distinct seeds is uncorrelated (the jitter), so any seed sequence reads
 * as wobble — no continuity needed to loop. A "none" filter renders the
 * same frame each time (still composes fine).
 */
export const renderLogoFrames = (opts: {
  logo: LogoArt
  markWidth: number
  count: number
}): ReadonlyArray<Uint8Array> => {
  const n = Math.max(1, opts.count)
  const out: Uint8Array[] = []
  for (let i = 0; i < n; i++) {
    const seed = (Math.floor((i / n) * 998) % 999) + 1
    out.push(renderLogoFrame({ logo: opts.logo, markWidth: opts.markWidth, seed }))
  }
  return out
}

/**
 * Logo placement on the media, normalised so a server bake reproduces
 * what the user positioned on any device:
 *  - x, y: top-left of the UNSCALED logo box in [0,1] of the media box
 *  - widthFrac: unscaled artwork width as a fraction of media width
 *  - scale: pinch multiplier (applied around the box center)
 *  - rotation: radians (clockwise), around the box center
 */
export interface LogoPlacement {
  readonly x: number
  readonly y: number
  readonly widthFrac: number
  readonly scale: number
  readonly rotation: number
}

/** Pixel geometry of the placed (scaled) logo on a W×H media box. */
const placedGeometry = (
  p: LogoPlacement,
  aspect: number,
  mediaW: number,
  mediaH: number,
) => {
  const boxW0 = p.widthFrac * mediaW
  const boxH0 = boxW0 * aspect
  const markWidth = boxW0 * p.scale
  const cx = p.x * mediaW + boxW0 / 2
  const cy = p.y * mediaH + boxH0 / 2
  return { markWidth, cx, cy }
}

/**
 * Build the composite descriptor (rotated logo bytes + clamped top/left)
 * for one frame. Positioned by center; clamped into the canvas so sharp
 * never throws on an edge/rotated overlay.
 */
const overlayFor = async (
  png: Uint8Array,
  geom: { cx: number; cy: number },
  rotation: number,
  mediaW: number,
  mediaH: number,
): Promise<sharp.OverlayOptions> => {
  let s = sharp(Buffer.from(png))
  if (rotation) {
    s = s.rotate((rotation * 180) / Math.PI, {
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
  }
  const { data, info } = await s.toBuffer({ resolveWithObject: true })
  const left = Math.round(geom.cx - info.width / 2)
  const top = Math.round(geom.cy - info.height / 2)
  return {
    input: data,
    left: Math.max(0, Math.min(mediaW - info.width, left)),
    top: Math.max(0, Math.min(mediaH - info.height, top)),
  }
}

/**
 * Composite a (single) logo onto a still image. Pass `jpeg: true` to
 * force JPEG output (e.g. for Instagram, which only takes static jpeg/png
 * feed images — flattens an animated webp's first frame).
 */
export const composeLogoOnImage = async (
  imageBytes: Uint8Array,
  placement: LogoPlacement,
  opts: { logo: LogoArt; seed?: number; jpeg?: boolean },
): Promise<Uint8Array> => {
  const base = sharp(Buffer.from(imageBytes)).rotate() // bake EXIF first
  const meta = await base.metadata()
  const W = meta.width ?? 0
  const H = meta.height ?? 0
  if (W === 0 || H === 0) return imageBytes
  const geom = placedGeometry(placement, opts.logo.aspect, W, H)
  const png = renderLogoFrame({
    logo: opts.logo,
    markWidth: geom.markWidth,
    seed: opts.seed,
  })
  const overlay = await overlayFor(png, geom, placement.rotation, W, H)
  let pipeline = base.composite([overlay])
  if (opts.jpeg) pipeline = pipeline.jpeg({ quality: 90 })
  const out = await pipeline.toBuffer()
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength)
}

/**
 * Composite a CYCLING logo onto an ordered set of base frames — for
 * animated outputs (wiggle gif, video frames). Frames must share W×H.
 */
export const composeLogoOnFrames = async (
  frames: ReadonlyArray<Uint8Array>,
  placement: LogoPlacement,
  opts: { logo: LogoArt },
): Promise<ReadonlyArray<Uint8Array>> => {
  if (frames.length === 0) return frames
  const meta = await sharp(Buffer.from(frames[0]!)).metadata()
  const W = meta.width ?? 0
  const H = meta.height ?? 0
  if (W === 0 || H === 0) return frames
  const geom = placedGeometry(placement, opts.logo.aspect, W, H)
  const logoFrames = renderLogoFrames({
    logo: opts.logo,
    markWidth: geom.markWidth,
    count: frames.length,
  })
  const out: Uint8Array[] = []
  for (let i = 0; i < frames.length; i++) {
    const overlay = await overlayFor(
      logoFrames[i % logoFrames.length]!,
      geom,
      placement.rotation,
      W,
      H,
    )
    const composed = await sharp(Buffer.from(frames[i]!))
      .composite([overlay])
      .png()
      .toBuffer()
    out.push(new Uint8Array(composed.buffer, composed.byteOffset, composed.byteLength))
  }
  return out
}

/**
 * Turn a STILL into a short looping animated GIF with the logo baked in —
 * for photo posts on platforms that show animation (X), where a static
 * JPEG can only carry a frozen logo. Downscaled to bound the gif size.
 */
export const composeLogoLoopGif = async (
  imageBytes: Uint8Array,
  placement: LogoPlacement,
  opts: { logo: LogoArt; frames?: number; delayMs?: number; maxWidth?: number },
): Promise<Uint8Array> => {
  const maxWidth = opts.maxWidth ?? 800
  const still = await sharp(Buffer.from(imageBytes))
    .rotate()
    .resize({ width: maxWidth, withoutEnlargement: true })
    .png()
    .toBuffer()
  const n = Math.max(2, opts.frames ?? 10)
  const baseFrames = Array.from({ length: n }, () => new Uint8Array(still))
  const composed = await composeLogoOnFrames(baseFrames, placement, opts)
  const gif = await sharp(
    composed.map((f) => Buffer.from(f)),
    { join: { animated: true } },
  )
    .gif({ delay: opts.delayMs ?? 90, loop: 0 })
    .toBuffer()
  return new Uint8Array(gif.buffer, gif.byteOffset, gif.byteLength)
}

/**
 * Bake the logo into an already-animated input (animated WebP / GIF — a
 * wigglegram), re-encoding to an animated GIF. Splits into frames,
 * composites a cycling logo on each, reassembles preserving delays.
 */
export const composeLogoOnAnimatedGif = async (
  animatedBytes: Uint8Array,
  placement: LogoPlacement,
  opts: { logo: LogoArt; maxWidth?: number },
): Promise<Uint8Array> => {
  const maxWidth = opts.maxWidth ?? 800
  const meta = await sharp(Buffer.from(animatedBytes), { animated: true }).metadata()
  const pages = meta.pages ?? 1
  const delays = meta.delay
  const frames: Uint8Array[] = []
  for (let i = 0; i < pages; i++) {
    const frame = await sharp(Buffer.from(animatedBytes), { page: i })
      .resize({ width: maxWidth, withoutEnlargement: true })
      .png()
      .toBuffer()
    frames.push(new Uint8Array(frame))
  }
  const composed = await composeLogoOnFrames(frames, placement, opts)
  const delay =
    Array.isArray(delays) && delays.length === composed.length ? delays : 90
  const gif = await sharp(
    composed.map((f) => Buffer.from(f)),
    { join: { animated: true } },
  )
    .gif({ delay, loop: 0 })
    .toBuffer()
  return new Uint8Array(gif.buffer, gif.byteOffset, gif.byteLength)
}
