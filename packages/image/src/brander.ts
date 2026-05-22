import { Buffer } from "node:buffer"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { dirname, resolve } from "node:path"
import { Context, Effect, Layer } from "effect"
import { Resvg } from "@resvg/resvg-js"
import satori, { type SatoriOptions } from "satori"
import sharp from "sharp"
import { BrandingConfig } from "./domain/branding.js"
import { ImageProcessFailed } from "./domain/error.js"

export interface BrandedImage {
  readonly bytes: Uint8Array
  readonly mimeType: string
  readonly width: number
  readonly height: number
}

/**
 * Satori takes its own loose JSX-object shape (not React types). Exporting a
 * simple alias keeps consumers from importing satori transitively just to type
 * a custom template.
 */
export type SatoriElement = {
  readonly type: string
  readonly props: { readonly children?: unknown; readonly style?: Record<string, unknown> } & Record<
    string,
    unknown
  >
  readonly key?: string | number | null
}

export interface BrandFont {
  readonly name: string
  readonly data: Uint8Array
  readonly weight?: 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900
  readonly style?: "normal" | "italic"
}

export interface BrandTemplateOptions {
  readonly element: SatoriElement
  /** Overlay box width in px; defaults to a content-driven width via Satori. */
  readonly width: number
  /** Overlay box height in px; required by Satori. */
  readonly height: number
  readonly position?: BrandingConfig["position"]
  /** Override the bundled Inter font (or add more weights/families). */
  readonly fonts?: ReadonlyArray<BrandFont>
}

const POSITION_TO_GRAVITY = {
  "top-left": "northwest",
  "top-right": "northeast",
  "bottom-left": "southwest",
  "bottom-right": "southeast",
} as const

const FONTS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../assets")

// Read once per process. brand() is called per image; keep the font in memory.
let cachedDefaultFonts: ReadonlyArray<BrandFont> | null = null
const loadDefaultFonts = async (): Promise<ReadonlyArray<BrandFont>> => {
  if (cachedDefaultFonts) return cachedDefaultFonts
  // Satori's opentype.js doesn't read woff — use raw OTF/TTF.
  const buf = await readFile(resolve(FONTS_DIR, "Inter-Regular.ttf"))
  cachedDefaultFonts = [
    {
      name: "Inter",
      data: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
      weight: 400,
      style: "normal",
    },
  ]
  return cachedDefaultFonts
}

/**
 * Default template — replicates the pre-Satori look: rounded translucent
 * black pill containing the (optional) logo above the (optional) text.
 * Logo SVG is embedded as a data URL `<img>` so animated SVGs flatten to
 * the first frame (Satori is a static rasterizer).
 */
const defaultTemplate = (config: BrandingConfig): BrandTemplateOptions | null => {
  const hasText = config.text != null && config.text.length > 0
  const hasLogo = config.logo != null
  if (!hasText && !hasLogo) return null

  const padX = Math.round(config.fontSize * 0.7)
  const padY = Math.round(config.fontSize * 0.45)
  const gap = Math.round(config.fontSize * 0.35)
  const radius = padY * 2

  const children: SatoriElement[] = []
  if (hasLogo) {
    const logoB64 = Buffer.from(config.logo!.svg).toString("base64")
    children.push({
      type: "img",
      props: {
        src: `data:image/svg+xml;base64,${logoB64}`,
        width: config.logo!.width,
        height: config.logo!.height,
        style: { display: "flex" },
      },
    })
  }
  if (hasText) {
    children.push({
      type: "div",
      props: {
        style: {
          color: config.color,
          fontSize: config.fontSize,
          fontWeight: 600,
          opacity: config.opacity,
          fontFamily: "Inter",
          lineHeight: 1,
          letterSpacing: "-0.01em",
        },
        children: config.text,
      },
    })
  }

  const element: SatoriElement = {
    type: "div",
    props: {
      style: {
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap,
        paddingTop: padY,
        paddingBottom: padY,
        paddingLeft: padX,
        paddingRight: padX,
        borderRadius: radius,
        backgroundColor: "rgba(0,0,0,0.55)",
      },
      children,
    },
  }

  // Estimate a reasonable bounding box. Satori autosizes content within
  // the given width/height; over-providing is safe (transparent padding).
  const textWidthEstimate = hasText
    ? Math.ceil(config.text!.length * config.fontSize * 0.55)
    : 0
  const contentWidth = Math.max(textWidthEstimate, hasLogo ? config.logo!.width : 0)
  const contentHeight =
    (hasLogo ? config.logo!.height : 0) +
    (hasText ? config.fontSize : 0) +
    (hasText && hasLogo ? gap : 0)

  return {
    element,
    width: contentWidth + padX * 2,
    height: contentHeight + padY * 2,
    position: config.position,
  }
}

const renderToPng = async (
  opts: BrandTemplateOptions,
  fallbackFonts: ReadonlyArray<BrandFont>,
): Promise<Buffer> => {
  const fonts = opts.fonts ?? fallbackFonts
  const satoriOpts: SatoriOptions = {
    width: opts.width,
    height: opts.height,
    fonts: fonts.map((f) => ({
      name: f.name,
      // Satori's types want Buffer | ArrayBuffer specifically.
      data: Buffer.from(f.data.buffer, f.data.byteOffset, f.data.byteLength),
      weight: f.weight ?? 400,
      style: f.style ?? "normal",
    })),
  }
  const svg = await satori(opts.element as never, satoriOpts)
  const png = new Resvg(svg, {
    fitTo: { mode: "width", value: opts.width },
    background: "rgba(0,0,0,0)",
  })
    .render()
    .asPng()
  return Buffer.from(png)
}

const make = Effect.gen(function* () {
  const brand = (
    input: { bytes: Uint8Array; mimeType?: string },
    config: BrandingConfig,
  ) =>
    Effect.tryPromise({
      try: async () => {
        const template = defaultTemplate(config)
        // .rotate() bakes EXIF orientation in before compositing, so the
        // brand overlay lands on an upright image (iOS JPEGs are
        // sensor-landscape + an orientation tag).
        const base = sharp(Buffer.from(input.bytes)).rotate()
        const pipeline = template
          ? base.composite([
              {
                input: await renderToPng(template, await loadDefaultFonts()),
                gravity: POSITION_TO_GRAVITY[template.position ?? config.position],
              },
            ])
          : base
        const result = await pipeline.toBuffer({ resolveWithObject: true })
        return {
          bytes: new Uint8Array(
            result.data.buffer,
            result.data.byteOffset,
            result.data.byteLength,
          ),
          mimeType: `image/${result.info.format}`,
          width: result.info.width,
          height: result.info.height,
        }
      },
      catch: (cause) => new ImageProcessFailed({ op: "brand", cause }),
    })

  /**
   * Power-user variant: caller supplies the full Satori element + bounds.
   * Use this for richer brand layouts (gradients, multi-column credits,
   * timestamp pills, etc.) that don't fit the text+logo BrandingConfig.
   */
  const brandWith = (
    input: { bytes: Uint8Array; mimeType?: string },
    template: BrandTemplateOptions,
  ) =>
    Effect.tryPromise({
      try: async () => {
        const overlay = await renderToPng(template, await loadDefaultFonts())
        const result = await sharp(Buffer.from(input.bytes))
          .rotate()
          .composite([
            {
              input: overlay,
              gravity: POSITION_TO_GRAVITY[template.position ?? "bottom-right"],
            },
          ])
          .toBuffer({ resolveWithObject: true })
        return {
          bytes: new Uint8Array(
            result.data.buffer,
            result.data.byteOffset,
            result.data.byteLength,
          ),
          mimeType: `image/${result.info.format}`,
          width: result.info.width,
          height: result.info.height,
        }
      },
      catch: (cause) => new ImageProcessFailed({ op: "brand", cause }),
    })

  return { brand, brandWith } as const
})

/**
 * Satori + resvg backed image brander. Default template replicates a
 * translucent pill with optional logo + text; `brandWith` exposes the
 * full Satori element tree for custom brand layouts.
 *
 * Ships with Inter-Regular bundled (~300KB, OFL-licensed). Pass custom
 * fonts via BrandTemplateOptions.fonts to override.
 */
export class ImageBrander extends Context.Tag("@awesumgram/image/ImageBrander")<
  ImageBrander,
  Effect.Effect.Success<typeof make>
>() {
  static readonly Live = Layer.effect(this, make)
}
