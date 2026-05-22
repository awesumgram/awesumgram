import { Config, Context, Effect, Layer } from "effect"
import { NodeOAuthClient, type NodeOAuthClientOptions } from "@atproto/oauth-client-node"
import { OAuthStores } from "./store.js"

// Atproto OAuth's loopback dev mode requires the redirect URI use the IP
// 127.0.0.1 (RFC 8252 — "localhost" hostname is explicitly disallowed).
const isLoopback = (url: string): boolean => /^http:\/\/127\.0\.0\.1(:\d+)?\/?$/.test(url)

const make = Effect.gen(function* () {
  // OAUTH_PUBLIC_URL is the public origin for OAuth redirect URIs. It's
  // almost always the same as the site's service endpoint, so fall back
  // to PDS_SERVICE_ENDPOINT — one less var to set. Override it only when
  // OAuth needs a different origin (e.g. 127.0.0.1 in loopback dev).
  const publicUrl = yield* Config.string("OAUTH_PUBLIC_URL").pipe(
    Config.orElse(() => Config.string("PDS_SERVICE_ENDPOINT")),
  )
  const clientName = yield* Config.string("OAUTH_CLIENT_NAME").pipe(
    Config.withDefault("awesumgram"),
  )
  const stores = yield* OAuthStores

  const redirectUri = `${publicUrl.replace(/\/$/, "")}/oauth/callback`
  const scope = "atproto"

  // For local dev, atproto OAuth supports a synthetic loopback client_id —
  // `client_id` MUST start with literal `http://localhost` (no path beyond
  // an optional `/`); the embedded `redirect_uri` MUST use 127.0.0.1.
  // OAUTH_PUBLIC_URL is the source of truth for redirect_uri, so it must
  // already use 127.0.0.1 in dev (see .env.example).
  if (publicUrl.startsWith("http://localhost") || publicUrl.startsWith("http://[::1]")) {
    throw new Error(
      `OAUTH_PUBLIC_URL must use 127.0.0.1 (not "localhost") in dev per RFC 8252. Got: ${publicUrl}`,
    )
  }
  const clientId = isLoopback(publicUrl)
    ? `http://localhost/?redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent(scope)}`
    : `${publicUrl.replace(/\/$/, "")}/client-metadata.json`

  const clientMetadata: NodeOAuthClientOptions["clientMetadata"] = {
    client_id: clientId,
    client_name: clientName,
    client_uri: publicUrl,
    redirect_uris: [redirectUri],
    response_types: ["code"],
    grant_types: ["authorization_code", "refresh_token"],
    scope,
    token_endpoint_auth_method: "none",
    application_type: "web",
    dpop_bound_access_tokens: true,
  }

  const client = new NodeOAuthClient({
    clientMetadata,
    stateStore: stores.stateStore,
    sessionStore: stores.sessionStore,
  })

  return client
})

/**
 * Federated ATProto OAuth client for visitor sign-in. Wraps NodeOAuthClient
 * with our libsql-backed state + session stores. Consumers use it to start
 * an auth flow (`client.authorize(handle)`), exchange the callback
 * (`client.callback(params)`), and restore sessions later
 * (`client.restore(did)`).
 *
 * In production, `OAUTH_PUBLIC_URL` should be your site's https URL — the
 * client_id will be `<url>/client-metadata.json`, which the framework also
 * serves. For local dev (http://localhost:*), a synthetic loopback client_id
 * is used per the atproto OAuth spec, so no tunnel is needed.
 */
export class OAuthClient extends Context.Tag("@awesumgram/atproto-oauth/OAuthClient")<
  OAuthClient,
  NodeOAuthClient
>() {
  /**
   * Requires `OAuthStores` in the runtime — consumers compose `OAuthStores.Live`
   * alongside the rest of their storage layer so the libsql client is shared
   * with Repo/Blob/etc. rather than instantiated a second time.
   */
  static readonly Live = Layer.effect(this, make)
}
