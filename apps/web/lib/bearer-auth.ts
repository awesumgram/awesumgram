import { createHmac, timingSafeEqual } from "node:crypto"

/**
 * Token-based auth for the native app. Same HMAC scheme as the legacy
 * admin cookie — we mint `{ issued }.{ expires }.{ hmac }` tokens that
 * the app stores in the iOS Keychain (expo-secure-store) and sends as
 * `Authorization: Bearer <token>` on every write request.
 *
 * The signing secret is the same ADMIN_SESSION_SECRET used by the
 * cookie-based admin login, so deployments don't need extra config.
 */

const TOKEN_DURATION_MS = 90 * 24 * 60 * 60 * 1000 // 90 days

const requireSecret = (): string => {
  const s = process.env.ADMIN_SESSION_SECRET
  if (!s) {
    throw new Error(
      "ADMIN_SESSION_SECRET not set — required for signing bearer tokens",
    )
  }
  return s
}

const sign = (payload: string): string =>
  createHmac("sha256", requireSecret()).update(payload).digest("hex")

const safeHexEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false
  try {
    return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"))
  } catch {
    return false
  }
}

export const mintBearerToken = (): string => {
  const issued = Date.now()
  const expires = issued + TOKEN_DURATION_MS
  const payload = `${issued}.${expires}`
  return `${payload}.${sign(payload)}`
}

/**
 * Verify a bearer token from the Authorization header. Returns true only
 * for tokens that (a) have a valid HMAC signature, and (b) haven't
 * expired. Constant-time comparison on the signature to prevent
 * timing-based forgery.
 */
export const verifyBearerToken = (token: string | null | undefined): boolean => {
  if (!token) return false
  const parts = token.split(".")
  if (parts.length !== 3) return false
  const [issuedStr, expiresStr, hmac] = parts
  if (!issuedStr || !expiresStr || !hmac) return false
  const expires = Number(expiresStr)
  if (!Number.isFinite(expires) || Date.now() > expires) return false
  const expected = sign(`${issuedStr}.${expiresStr}`)
  return safeHexEqual(hmac, expected)
}

/**
 * Pull the bearer token out of a Request and verify it in one shot.
 * Routes use this as their auth gate before doing any work.
 */
export const isBearerAuthorized = (req: Request): boolean => {
  const header = req.headers.get("authorization") ?? req.headers.get("Authorization")
  if (!header) return false
  const m = header.match(/^Bearer\s+(.+)$/i)
  if (!m) return false
  return verifyBearerToken(m[1])
}

export const verifyPassword = (input: string): boolean => {
  const expected = process.env.ADMIN_PASSWORD
  if (!expected) return false
  if (input.length !== expected.length) return false
  let mismatch = 0
  for (let i = 0; i < input.length; i++) {
    mismatch |= input.charCodeAt(i) ^ expected.charCodeAt(i)
  }
  return mismatch === 0
}
