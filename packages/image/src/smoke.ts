import { Buffer } from "node:buffer"
import { writeFile } from "node:fs/promises"
import { Effect, Layer, Schema } from "effect"
import sharp from "sharp"
import { BrandingConfig } from "./domain/branding.js"
import { ImageBrander } from "./brander.js"
import { BlurPlaceholder } from "./placeholder.js"

const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <circle cx="50" cy="50" r="44" fill="#ff3366"/>
  <text x="50" y="62" text-anchor="middle" fill="white" font-family="sans-serif" font-weight="800" font-size="38">AG</text>
</svg>`

const program = Effect.gen(function* () {
  const brander = yield* ImageBrander
  const placeholder = yield* BlurPlaceholder

  const source = yield* Effect.promise(() =>
    sharp({
      create: { width: 800, height: 600, channels: 4, background: { r: 30, g: 80, b: 140, alpha: 1 } },
    })
      .png()
      .toBuffer(),
  )
  const sourceBytes = new Uint8Array(source.buffer, source.byteOffset, source.byteLength)

  // Branding with both logo and text
  const config = Schema.decodeSync(BrandingConfig)({
    text: "@awesumgram",
    logo: { svg: logoSvg, width: 56, height: 56 },
  })
  const branded = yield* brander.brand({ bytes: sourceBytes }, config)
  console.log(
    `BRANDED: ${branded.width}x${branded.height} ${branded.mimeType} (${branded.bytes.length} bytes)`,
  )

  const placeholderUri = yield* placeholder.generate({ bytes: sourceBytes })
  console.log(`PLACEHOLDER: ${placeholderUri.length} chars (${placeholderUri.slice(0, 60)}…)`)

  const out = "/tmp/awesumgram-branded.png"
  yield* Effect.promise(() => writeFile(out, Buffer.from(branded.bytes)))
  console.log("WROTE:", out)
})

await Effect.runPromise(
  program.pipe(Effect.provide(Layer.mergeAll(ImageBrander.Live, BlurPlaceholder.Live))),
)
