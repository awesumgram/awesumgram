# AwesumGram

A self-hosted, headless **POSSE** platform — **P**ublish (on your) **O**wn **S**ite, **S**yndicate **E**lsewhere — built on the [AT Protocol](https://atproto.com).

You own your content on your own single-user PDS (Personal Data Server, identified by `did:web`). You post media from your phone, it lands in your repo, and it syndicates out to the places people already are — X, Instagram, Bluesky.

- **Own the source of truth.** Posts live in your PDS as ATProto records; the platforms get copies.
- **Headless.** The Next.js app is a thin shell over the framework packages — bring your own front end, or use the example one.
- **Media-first.** Photos, videos, wigglegrams (animated stereo frames), and live streaming.
- **Bring your brand.** Upload a logo; it's baked into the assets syndicated off-platform, while your own site stays clean.

> AwesumGram is to **awesumgram.com** what WordPress is to WordPress.com: self-host it for free, or let us host it for you.

## Repository layout

```
apps/
  web/                 Next.js headless server: ATProto XRPC endpoints,
                       device pairing, ingest, syndication, setup wizard
packages/
  atproto-primitives/  shared domain types (NSID, Rkey, CID…)
  atproto-identity/    did:web identity + signing key
  atproto-pds/         the PDS: repo + blob storage (sqlite / vercel)
  atproto-oauth/       visitor sign-in (ATProto OAuth)
  ingest/              image / video / wiggle ingest pipelines
  image/               sharp-based branding, blur placeholders, logo bake
  wiggle/              wigglegram (stereo frame) generation
  live/                live streaming (Cloudflare Stream)
  syndication/         POSSE providers: Bluesky, X, Instagram
  setup-wizard/        first-run installer (env + providers + deploy)
  config/              encrypted-at-rest config store
  ui/                  shared UI components
```

Each feature package owns its domain and exposes an [Effect](https://effect.website) service as its public API.

## Quick start (self-host)

```bash
bun install
cp apps/web/.env.example apps/web/.env   # then fill in the required values
bun dev
```

See `apps/web/.env.example` for the full, documented configuration — identity,
storage, the phone-upload secret, and optional syndication providers.

### Deploy

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/awesumgram/awesumgram&root-directory=apps/web&project-name=awesumgram&repository-name=awesumgram)

Set the environment variables from `apps/web/.env.example` in your deploy, then
open the site — the first-run setup wizard walks you through identity, storage,
and providers. (Don't want to run it yourself? [awesumgram.com](https://awesumgram.com) hosts it for you.)

## Using the packages

The framework ships as versioned `@awesumgram/*` packages on npm, so you can
build your own front end or tooling on top:

```bash
npm install @awesumgram/atproto-pds @awesumgram/ingest @awesumgram/syndication
```

## Contributing

Issues and PRs welcome — see [CONTRIBUTING.md](./CONTRIBUTING.md) and
[SECURITY.md](./SECURITY.md). Releases are managed with
[changesets](https://github.com/changesets/changesets).

## License

[GPL-2.0-or-later](./LICENSE).
