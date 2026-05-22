import { Buffer } from "node:buffer"
import { writeFile } from "node:fs/promises"
import { Effect, Layer, ManagedRuntime } from "effect"
import sharp from "sharp"
import { Wiggle } from "./wiggle.js"
import { LocalFfmpegWiggle } from "./provider/local-ffmpeg/index.js"

const layer = LocalFfmpegWiggle.Live
const runtime = ManagedRuntime.make(layer)

// Build three frames at slight horizontal offsets to simulate parallax.
const makeFrame = async (offset: number): Promise<Uint8Array> => {
  const buf = await sharp({
    create: {
      width: 400,
      height: 300,
      channels: 4,
      background: { r: 30, g: 30, b: 60, alpha: 1 },
    },
  })
    .composite([
      {
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120">
            <circle cx="60" cy="60" r="50" fill="#ff8844"/>
          </svg>`,
        ),
        top: 90,
        left: 100 + offset,
      },
    ])
    .png()
    .toBuffer()
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
}

const frames = await Promise.all([makeFrame(-8), makeFrame(0), makeFrame(8)])

const result = await runtime.runPromise(
  Effect.gen(function* () {
    const wiggle = yield* Wiggle
    return yield* wiggle.generate(frames, { fps: 8, format: "webp" })
  }),
)

console.log(
  `WIGGLE: ${result.frameCount} frames → ${result.mimeType} (${result.bytes.length} bytes)`,
)
const out = "/tmp/awesumgram-wiggle.webp"
await writeFile(out, Buffer.from(result.bytes))
console.log("WROTE:", out)

await runtime.dispose()
