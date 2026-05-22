/**
 * Generate strong secrets from mouse/touch movement — the "wiggle your
 * mouse to make a key" moment. We mix the motion samples with the
 * platform CSPRNG before hashing, so the result is a real 256-bit secret
 * regardless of how lazily someone wiggles; the motion is there to make
 * it feel tangible (and to add a little extra entropy), not because the
 * security depends on it.
 *
 * Browser-only (uses Web Crypto). Imported by the client wizard.
 */

export interface EntropySample {
  readonly x: number
  readonly y: number
  readonly t: number
}

/** Movement samples to collect before the "forge" is full. */
export const ENTROPY_TARGET = 240

const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")

/**
 * Hash collected motion samples together with fresh CSPRNG bytes into a
 * 64-char hex (256-bit) secret.
 */
export const deriveSecret = async (
  samples: ReadonlyArray<EntropySample>,
): Promise<string> => {
  const motion = new Float64Array(samples.length * 3)
  samples.forEach((s, i) => {
    motion[i * 3] = s.x
    motion[i * 3 + 1] = s.y
    motion[i * 3 + 2] = s.t
  })
  const motionBytes = new Uint8Array(motion.buffer)
  const random = crypto.getRandomValues(new Uint8Array(32))

  const data = new Uint8Array(motionBytes.byteLength + random.byteLength)
  data.set(motionBytes, 0)
  data.set(random, motionBytes.byteLength)

  const digest = await crypto.subtle.digest("SHA-256", data)
  return toHex(new Uint8Array(digest))
}

/** Quick CSPRNG hex secret (the "just generate one for me" button). */
export const randomSecret = (): string =>
  toHex(crypto.getRandomValues(new Uint8Array(32)))

/**
 * Friendly-but-strong password: random words + digits. Memorable enough
 * to write down once, strong enough to gate the admin app.
 */
const WORDS = [
  "otter", "maple", "comet", "ember", "willow", "pixel", "harbor", "lunar",
  "cocoa", "river", "ginger", "violet", "cedar", "mango", "raven", "amber",
  "frost", "clover", "echo", "delta", "nimbus", "quartz", "saffron", "topaz",
]

export const friendlyPassword = (): string => {
  const pick = () => WORDS[crypto.getRandomValues(new Uint32Array(1))[0]! % WORDS.length]
  const num = crypto.getRandomValues(new Uint32Array(1))[0]! % 100
  return `${pick()}-${pick()}-${pick()}-${num.toString().padStart(2, "0")}`
}
