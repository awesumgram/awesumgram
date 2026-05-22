import { Config, Context, Effect, Layer, Option } from "effect"
import { Sandbox } from "@vercel/sandbox"
import { WiggleFailed } from "../../domain/error.js"
import { Wiggle, type WiggleImpl } from "../../wiggle.js"

const configMake = Effect.gen(function* () {
  const snapshotId = yield* Config.string("VERCEL_FFMPEG_SNAPSHOT_ID").pipe(Config.option)
  const timeoutMs = yield* Config.integer("VERCEL_SANDBOX_TIMEOUT_MS").pipe(
    Config.withDefault(120_000),
  )
  return { snapshotId, timeoutMs } as const
})

export class VercelSandboxConfig extends Context.Tag(
  "@awesumgram/wiggle/provider/vercel-sandbox/VercelSandboxConfig",
)<VercelSandboxConfig, Effect.Effect.Success<typeof configMake>>() {
  static readonly Live = Layer.effect(this, configMake)
}

const ensureFfmpeg = async (sandbox: Sandbox): Promise<void> => {
  const check = await sandbox.runCommand("which", ["ffmpeg"])
  if (check.exitCode === 0) return
  // Fresh sandboxes are Debian-based Node images — apt-get works.
  const update = await sandbox.runCommand("apt-get", ["update", "-y"])
  if (update.exitCode !== 0) {
    throw new Error(`apt-get update failed: exit ${update.exitCode}`)
  }
  const install = await sandbox.runCommand("apt-get", ["install", "-y", "ffmpeg"])
  if (install.exitCode !== 0) {
    throw new Error(`apt-get install ffmpeg failed: exit ${install.exitCode}`)
  }
}

const withSandbox = async <A>(
  config: Effect.Effect.Success<typeof configMake>,
  fn: (sandbox: Sandbox) => Promise<A>,
): Promise<A> => {
  const params = Option.isSome(config.snapshotId)
    ? {
        source: { type: "snapshot" as const, snapshotId: config.snapshotId.value },
        timeout: config.timeoutMs,
      }
    : { timeout: config.timeoutMs }
  const sandbox = await Sandbox.create(params)
  try {
    if (Option.isNone(config.snapshotId)) {
      // First-call install — slow. For prod, create a sandbox once, snapshot
      // it with ffmpeg installed, and set VERCEL_FFMPEG_SNAPSHOT_ID.
      await ensureFfmpeg(sandbox)
    }
    return await fn(sandbox)
  } finally {
    await sandbox.stop().catch(() => undefined)
  }
}

const argsForGenerate = (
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
  return ["-y", "-framerate", String(fps), "-i", inputPattern, "-loop", "0", outputPath]
}

const mimeForFormat = (format: "webp" | "gif" | "mp4"): string => {
  if (format === "webp") return "image/webp"
  if (format === "mp4") return "video/mp4"
  return "image/gif"
}

const stderrOf = async (result: { stderr: () => Promise<string> }): Promise<string> => {
  try {
    return (await result.stderr()).slice(0, 500)
  } catch {
    return ""
  }
}

const make = Effect.gen(function* () {
  const config = yield* VercelSandboxConfig

  const impl: WiggleImpl = {
    generate: (frames, options) =>
      Effect.tryPromise({
        try: () =>
          withSandbox(config, async (sandbox) => {
            if (frames.length < 2) throw new Error(`wiggle needs ≥2 frames; got ${frames.length}`)
            const fps = options?.fps ?? 6
            const format = options?.format ?? "webp"
            const padW = String(frames.length - 1).length

            await sandbox.writeFiles(
              frames.map((bytes, i) => ({
                path: `/tmp/frame_${String(i).padStart(padW, "0")}.png`,
                content: bytes,
              })),
            )

            const result = await sandbox.runCommand(
              "ffmpeg",
              argsForGenerate(
                format,
                fps,
                `/tmp/frame_%0${padW}d.png`,
                `/tmp/out.${format}`,
              ) as string[],
            )
            if (result.exitCode !== 0) {
              throw new Error(`ffmpeg exited ${result.exitCode}\n${await stderrOf(result)}`)
            }

            const out = await sandbox.readFileToBuffer({ path: `/tmp/out.${format}` })
            if (!out) throw new Error("ffmpeg output missing")
            return {
              bytes: new Uint8Array(out.buffer, out.byteOffset, out.byteLength),
              mimeType: mimeForFormat(format),
              frameCount: frames.length,
            }
          }),
        catch: (cause) => new WiggleFailed({ op: "generate", cause }),
      }),

    extractFrames: (videoBytes, options) =>
      Effect.tryPromise({
        try: () =>
          withSandbox(config, async (sandbox) => {
            if (options.frameCount < 2) {
              throw new Error(`frameCount must be ≥ 2; got ${options.frameCount}`)
            }
            if (options.durationMs <= 0) {
              throw new Error(`durationMs must be > 0; got ${options.durationMs}`)
            }

            await sandbox.writeFiles([{ path: "/tmp/input", content: videoBytes }])

            const startSec = options.startMs / 1000
            const durationSec = options.durationMs / 1000
            const fps = options.frameCount / durationSec
            const padW = String(options.frameCount).length

            const result = await sandbox.runCommand("ffmpeg", [
              "-y",
              "-ss",
              String(startSec),
              "-i",
              "/tmp/input",
              "-t",
              String(durationSec),
              "-vf",
              `fps=${fps}`,
              "-vframes",
              String(options.frameCount),
              `/tmp/frame_%0${padW}d.png`,
            ])
            if (result.exitCode !== 0) {
              throw new Error(`ffmpeg exited ${result.exitCode}\n${await stderrOf(result)}`)
            }

            const frames: Uint8Array[] = []
            for (let i = 1; i <= options.frameCount; i++) {
              const name = `frame_${String(i).padStart(padW, "0")}.png`
              const buf = await sandbox.readFileToBuffer({ path: `/tmp/${name}` })
              if (!buf) throw new Error(`extracted ${name} missing`)
              frames.push(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength))
            }
            return frames
          }),
        catch: (cause) => new WiggleFailed({ op: "extractFrames", cause }),
      }),
  }

  return impl
})

/**
 * Wiggle generator backed by @vercel/sandbox. Spins a Linux sandbox VM per
 * call, installs ffmpeg (or boots from a pre-baked snapshot), writes
 * frames / video in, runs ffmpeg, reads results back, stops the sandbox.
 *
 * Auth: uses VERCEL_OIDC_TOKEN (Vercel-deployed) or set explicitly via
 * @vercel/sandbox's credentials chain.
 *
 * Env:
 *   VERCEL_FFMPEG_SNAPSHOT_ID   recommended for prod — snapshot with
 *                                ffmpeg pre-installed. Without it, each
 *                                call does `apt-get install ffmpeg` (slow).
 *   VERCEL_SANDBOX_TIMEOUT_MS   default 120000 (2 min)
 *
 * For local dev, prefer LocalFfmpegWiggle (no sandbox overhead).
 */
export class VercelSandboxWiggle {
  static readonly Live = Layer.effect(Wiggle, make).pipe(
    Layer.provide(VercelSandboxConfig.Live),
  )
}
