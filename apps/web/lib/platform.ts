import { SqliteBlobStorage } from "@awesumgram/atproto-pds/blob"
import { VercelBlobStorage } from "@awesumgram/atproto-pds/provider/vercel"
import { LocalFfmpegWiggle } from "@awesumgram/wiggle/provider/local-ffmpeg"
import { VercelSandboxWiggle } from "@awesumgram/wiggle/provider/vercel-sandbox"

/**
 * Deploy platform. VERCEL=1 is set automatically on Vercel; everything
 * else is treated as a local / self-hosted deployment. This single
 * switch decides which platform-specific adapters get mounted, so the
 * rest of the runtime composition stays platform-agnostic. (The setup
 * wizard reads this to know which guidance to show.)
 *
 * Note: SQL stays Libsql on both — the deployer just points LIBSQL_URL
 * at a file locally or a Turso URL on Vercel.
 */
export const PLATFORM: "vercel" | "local" =
  process.env.VERCEL === "1" ? "vercel" : "local"

export const isVercel = PLATFORM === "vercel"

/**
 * Blob storage adapter: an object store (Vercel Blob) on Vercel, where
 * there's no persistent disk; inline-sqlite locally (blobs live in the
 * same DB — zero extra config for self-hosters).
 */
export const blobLayer = isVercel
  ? VercelBlobStorage.Live
  : SqliteBlobStorage.Live

/**
 * Wiggle generator: the Vercel sandbox runs ffmpeg in
 * @vercel/sandbox; locally we shell out to the ffmpeg binary on PATH.
 */
export const wiggleLayer = isVercel
  ? VercelSandboxWiggle.Live
  : LocalFfmpegWiggle.Live
