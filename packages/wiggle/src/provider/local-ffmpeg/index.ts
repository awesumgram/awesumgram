import { spawn } from "node:child_process"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Config, Context, Effect, Layer } from "effect"
import { WiggleFailed } from "../../domain/error.js"
import { Wiggle, type WiggleImpl } from "../../wiggle.js"

const configMake = Effect.gen(function* () {
  const binary = yield* Config.string("FFMPEG_BIN").pipe(Config.withDefault("ffmpeg"))
  return { binary } as const
})

export class LocalFfmpegConfig extends Context.Tag(
  "@awesumgram/wiggle/provider/local-ffmpeg/LocalFfmpegConfig",
)<LocalFfmpegConfig, Effect.Effect.Success<typeof configMake>>() {
  static readonly Live = Layer.effect(this, configMake)
}

const runFfmpeg = (binary: string, args: ReadonlyArray<string>, cwd: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const proc = spawn(binary, args as string[], { cwd, stdio: ["ignore", "pipe", "pipe"] })
    let stderr = ""
    proc.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf-8")
    })
    proc.on("error", reject)
    proc.on("close", (code) => {
      if (code === 0) resolve()
      else reject(new Error(`ffmpeg exited ${code}\n${stderr}`))
    })
  })

const argsFor = (
  format: "webp" | "gif" | "mp4",
  fps: number,
  inputPattern: string,
  outputPath: string,
): ReadonlyArray<string> => {
  if (format === "webp") {
    return [
      "-y",
      "-framerate",
      String(fps),
      "-i",
      inputPattern,
      "-loop",
      "0",
      "-c:v",
      "libwebp",
      "-q:v",
      "80",
      outputPath,
    ]
  }
  if (format === "mp4") {
    // libx264 needs even dimensions; -pix_fmt yuv420p for broad device compat;
    // +faststart so the moov atom is at the start (X / IG / bsky web players
    // start decoding before the whole file lands). Social platforms loop
    // short videos natively, so we don't pad / duplicate the sequence.
    return [
      "-y",
      "-framerate",
      String(fps),
      "-i",
      inputPattern,
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      "-vf",
      "scale=trunc(iw/2)*2:trunc(ih/2)*2",
      outputPath,
    ]
  }
  return [
    "-y",
    "-framerate",
    String(fps),
    "-i",
    inputPattern,
    "-loop",
    "0",
    outputPath,
  ]
}

const mimeFor = (format: "webp" | "gif" | "mp4"): string => {
  if (format === "webp") return "image/webp"
  if (format === "mp4") return "video/mp4"
  return "image/gif"
}

/**
 * Sniff a frame's image format from its magic bytes so we can write it
 * with the right file extension for ffmpeg's image2 demuxer.
 *   - JPEG: FF D8 FF
 *   - PNG:  89 50 4E 47
 * Defaults to png for anything unrecognised.
 */
const frameExtension = (bytes: Uint8Array): "jpg" | "png" => {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpg"
  }
  return "png"
}

const make = Effect.gen(function* () {
  const config = yield* LocalFfmpegConfig

  const impl: WiggleImpl = {
    generate: (frames, options) =>
      Effect.tryPromise({
        try: async () => {
          if (frames.length < 2) {
            throw new Error("wiggle requires at least 2 frames")
          }
          const fps = options?.fps ?? 6
          const format = options?.format ?? "webp"

          const dir = await mkdtemp(join(tmpdir(), "wiggle-"))
          try {
            // Frames can arrive as PNG (web canvas extraction) OR JPEG
            // (native VisionCamera takePhoto). Write each with the
            // extension matching its actual content so ffmpeg's image2
            // demuxer picks the right decoder — a JPEG in a .png-named
            // file can trip up the glob-based input pattern.
            const ext = frameExtension(frames[0]!)
            const padWidth = String(frames.length - 1).length
            await Promise.all(
              frames.map((bytes, i) => {
                const name = `frame_${String(i).padStart(padWidth, "0")}.${ext}`
                return writeFile(join(dir, name), bytes)
              }),
            )

            const inputPattern = `frame_%0${padWidth}d.${ext}`
            const outputPath = join(dir, `out.${format}`)
            await runFfmpeg(config.binary, argsFor(format, fps, inputPattern, outputPath), dir)
            const out = await readFile(outputPath)
            return {
              bytes: new Uint8Array(out.buffer, out.byteOffset, out.byteLength),
              mimeType: mimeFor(format),
              frameCount: frames.length,
            }
          } finally {
            await rm(dir, { recursive: true, force: true })
          }
        },
        catch: (cause) => new WiggleFailed({ op: "generate", cause }),
      }),

    extractFrames: (videoBytes, options) =>
      Effect.tryPromise({
        try: async () => {
          if (options.frameCount < 2) {
            throw new Error(`frameCount must be >= 2; got ${options.frameCount}`)
          }
          if (options.durationMs <= 0) {
            throw new Error(`durationMs must be > 0; got ${options.durationMs}`)
          }

          const dir = await mkdtemp(join(tmpdir(), "wiggle-extract-"))
          try {
            const inputPath = join(dir, "input")
            await writeFile(inputPath, videoBytes)

            const startSeconds = options.startMs / 1000
            const durationSeconds = options.durationMs / 1000
            const fps = options.frameCount / durationSeconds
            const padWidth = String(options.frameCount).length

            // -ss before -i = fast seek (keyframe-snapped); duplicate -ss after
            // -i would be slow but accurate. Fast seek is fine for wiggle.
            const args = [
              "-y",
              "-ss",
              String(startSeconds),
              "-i",
              inputPath,
              "-t",
              String(durationSeconds),
              "-vf",
              `fps=${fps}`,
              "-vframes",
              String(options.frameCount),
              `frame_%0${padWidth}d.png`,
            ]
            await runFfmpeg(config.binary, args, dir)

            const frames: Uint8Array[] = []
            for (let i = 1; i <= options.frameCount; i++) {
              const name = `frame_${String(i).padStart(padWidth, "0")}.png`
              const buf = await readFile(join(dir, name))
              frames.push(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength))
            }
            return frames
          } finally {
            await rm(dir, { recursive: true, force: true })
          }
        },
        catch: (cause) => new WiggleFailed({ op: "extractFrames", cause }),
      }),
  }

  return impl
})

/**
 * Wiggle generator backed by the local `ffmpeg` binary (path from FFMPEG_BIN,
 * defaults to `ffmpeg` on PATH). Writes frames to a temp dir, shells out via
 * child_process.spawn, reads the output, cleans up. Good for dev and any
 * environment where a real ffmpeg binary is available.
 */
export class LocalFfmpegWiggle {
  static readonly Live = Layer.effect(Wiggle, make).pipe(
    Layer.provide(LocalFfmpegConfig.Live),
  )
}
