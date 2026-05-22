import { Context, type Effect } from "effect"
import type { WiggleFailed } from "./domain/error.js"

export interface WiggleOutput {
  readonly bytes: Uint8Array
  readonly mimeType: string
  readonly frameCount: number
}

export interface WiggleOptions {
  /** Frames per second of the animated output. Default 6 (≈ classic wigglegram cadence). */
  readonly fps?: number
  /** Output format. webp = browser-friendly, gif = wider compat, mp4 = social-syndication. Default webp. */
  readonly format?: "webp" | "gif" | "mp4"
}

export interface ExtractFramesOptions {
  /** Start of the extracted range, in milliseconds. */
  readonly startMs: number
  /** Duration of the extracted range, in milliseconds. */
  readonly durationMs: number
  /** How many frames to evenly sample across the range. */
  readonly frameCount: number
}

export interface WiggleImpl {
  /**
   * Take N source frames (same dimensions, PNG bytes ideally) and produce a
   * looping animated webp/gif. For wiggle stereoscopy use 2 frames captured
   * with a small horizontal offset; for "wobble 3D" feel, 3–4 frames.
   */
  readonly generate: (
    frames: ReadonlyArray<Uint8Array>,
    options?: WiggleOptions,
  ) => Effect.Effect<WiggleOutput, WiggleFailed>

  /**
   * Sample N evenly-spaced PNG frames from a portion of a video. Pairs with
   * `generate` to turn a video clip into a wiggle.
   */
  readonly extractFrames: (
    videoBytes: Uint8Array,
    options: ExtractFramesOptions,
  ) => Effect.Effect<ReadonlyArray<Uint8Array>, WiggleFailed>
}

/**
 * Abstract wiggle generator. Multi-impl per the adapter convention — local
 * ffmpeg binary today; Vercel sandbox + (potentially) wasm-ffmpeg later.
 */
export class Wiggle extends Context.Tag("@awesumgram/wiggle/Wiggle")<
  Wiggle,
  WiggleImpl
>() {}
