/** @type {import('next').NextConfig} */
const nextConfig = {
  // Most workspace packages ship pre-built dist/.js; these export source
  // (TSX components) that Next needs to transpile.
  transpilePackages: ["@awesumgram/ui", "@awesumgram/setup-wizard"],
  // Native + heavyweight server-only deps that should run in Node as-is,
  // not get bundled into route chunks.
  serverExternalPackages: [
    "sharp",
    "@resvg/resvg-js",
    "satori",
    "@libsql/client",
    "libsql",
    "@libsql/hrana-client",
    "@libsql/isomorphic-fetch",
    "@libsql/isomorphic-ws",
    "@atproto/crypto",
    "@atproto/repo",
    "@atproto/common-web",
    "@atproto/lex-data",
    "@atproto/syntax",
  ],
  experimental: {
    serverActions: {
      bodySizeLimit: "10mb",
    },
  },
}

export default nextConfig
