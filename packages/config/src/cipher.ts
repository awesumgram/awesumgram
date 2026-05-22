import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto"
import { Context, Effect, Layer } from "effect"
import { ConfigCryptoFailed } from "./domain/error.js"

// AES-256-GCM: authenticated encryption (confidentiality + tamper
// detection). Each value gets a fresh 12-byte IV; we store
// `iv:authTag:ciphertext`, all base64.
const ALGORITHM = "aes-256-gcm"

/**
 * 32-byte key derived from a dedicated env secret. Kept separate from
 * ADMIN_SESSION_SECRET (which falls back) so rotating login/session
 * signing doesn't make every stored secret undecryptable. The key lives
 * ONLY in env — never in the database.
 */
const deriveKey = (): Buffer => {
  const secret = process.env.CONFIG_SECRET_KEY ?? process.env.ADMIN_SESSION_SECRET
  if (!secret) {
    throw new Error(
      "CONFIG_SECRET_KEY (or ADMIN_SESSION_SECRET) must be set to encrypt config secrets",
    )
  }
  return createHash("sha256").update(secret).digest()
}

const make = Effect.sync(() => {
  const encrypt = (plaintext: string) =>
    Effect.try({
      try: () => {
        const iv = randomBytes(12)
        const cipher = createCipheriv(ALGORITHM, deriveKey(), iv)
        const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()])
        const tag = cipher.getAuthTag()
        return [
          iv.toString("base64"),
          tag.toString("base64"),
          ciphertext.toString("base64"),
        ].join(":")
      },
      catch: (cause) => new ConfigCryptoFailed({ op: "encrypt", cause }),
    })

  const decrypt = (blob: string) =>
    Effect.try({
      try: () => {
        const [ivB64, tagB64, dataB64] = blob.split(":")
        if (!ivB64 || !tagB64 || !dataB64) {
          throw new Error("malformed ciphertext")
        }
        const decipher = createDecipheriv(ALGORITHM, deriveKey(), Buffer.from(ivB64, "base64"))
        decipher.setAuthTag(Buffer.from(tagB64, "base64"))
        return Buffer.concat([
          decipher.update(Buffer.from(dataB64, "base64")),
          decipher.final(),
        ]).toString("utf8")
      },
      catch: (cause) => new ConfigCryptoFailed({ op: "decrypt", cause }),
    })

  return { encrypt, decrypt } as const
})

/**
 * Symmetric cipher for config secrets. Encrypts/decrypts with an
 * env-derived AES-256-GCM key so the database only ever holds opaque
 * ciphertext.
 */
export class SecretCipher extends Context.Tag("@awesumgram/config/SecretCipher")<
  SecretCipher,
  Effect.Effect.Success<typeof make>
>() {
  static readonly Live = Layer.effect(this, make)
}
