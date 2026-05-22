import { Layer, ManagedRuntime } from "effect"
import { DidDocumentBuilder, OwnerAccount } from "@awesumgram/atproto-identity"
import { Repo, RepoStorage } from "@awesumgram/atproto-pds"
import { Libsql } from "@awesumgram/atproto-pds/provider/libsql"
import { ConfigStore, SecretCipher } from "@awesumgram/config"
import {
  Ingest,
  IngestAuth,
  TextIngest,
  VideoIngest,
  WiggleIngest,
} from "@awesumgram/ingest"
import { ImageTransformer } from "@awesumgram/image"
import { OAuthClient, OAuthStores } from "@awesumgram/atproto-oauth"
import { BlueskySyndicator } from "@awesumgram/syndication/provider/bluesky"
import { XSyndicator } from "@awesumgram/syndication/provider/x"
import { InstagramSyndicator } from "@awesumgram/syndication/provider/instagram"
import { CloudflareStream, LiveIngest } from "@awesumgram/live"
import { blobLayer, wiggleLayer } from "./platform"

/**
 * One ManagedRuntime per Next.js process — built at module-init, reused
 * across requests. All layer constructors (libsql client pool, ephemeral
 * keypair if PDS_PRIVATE_KEY isn't set, etc.) fire once here.
 *
 * Env vars consumed (see .env.example):
 *   PDS_OWNER_DID, PDS_OWNER_HANDLE, PDS_SERVICE_ENDPOINT  — identity
 *   PDS_PRIVATE_KEY (optional, hex)                         — signing key
 *   LIBSQL_URL                                              — file:./data/pds.db
 *   INGEST_SECRET                                           — bearer token
 *   INGEST_BRAND_TEXT (optional)                            — watermark text
 *   FFMPEG_BIN (optional)                                   — defaults to "ffmpeg"
 */
// Storage composes over one Libsql SqlClient (LIBSQL_URL — a file
// locally, a Turso URL on Vercel). The blob adapter is platform-chosen
// (object store on Vercel, inline-sqlite locally) — see ./platform.
const storage = Layer.mergeAll(
  RepoStorage.Live,
  blobLayer,
  OAuthStores.Live,
  ConfigStore.Live,
).pipe(Layer.provide(Libsql.Live), Layer.provide(SecretCipher.Live))

// Each syndicator is opt-in — only wire when its env is set so the app boots
// cleanly without it. The admin action uses Effect.serviceOption so missing
// providers degrade gracefully (no button shown).
const syndicationLayer = Layer.mergeAll(
  process.env.BSKY_SYNDICATE_HANDLE ? BlueskySyndicator.Live : Layer.empty,
  process.env.X_CONSUMER_KEY ? XSyndicator.Live : Layer.empty,
  process.env.INSTAGRAM_USER_ID ? InstagramSyndicator.Live : Layer.empty,
)

const services = Layer.mergeAll(
  Repo.Live,
  DidDocumentBuilder.Live,
  OwnerAccount.Live,
  IngestAuth.Live,
  wiggleLayer,
  ImageTransformer.Live,
  OAuthClient.Live,
  syndicationLayer,
).pipe(Layer.provideMerge(storage))

// Live streaming is opt-in (CLOUDFLARE_API_TOKEN). The Cloudflare client is
// provided alongside LiveIngest so it never leaks as an outer requirement;
// routes use Effect.serviceOption so the app degrades gracefully when unset.
const liveServiceLayer = process.env.CLOUDFLARE_API_TOKEN
  ? LiveIngest.Live.pipe(Layer.provide(CloudflareStream.Live))
  : Layer.empty

const layer = Layer.mergeAll(
  Ingest.Live,
  WiggleIngest.Live,
  TextIngest.Live,
  VideoIngest.Live,
  liveServiceLayer,
).pipe(Layer.provideMerge(services))

export const runtime = ManagedRuntime.make(layer)
