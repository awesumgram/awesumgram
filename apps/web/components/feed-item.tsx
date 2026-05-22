import { Wiggle } from "@/components/wiggle"

export type BlobRef = {
  $type?: string
  ref?: { $link?: string }
  mimeType?: string
}

export type FeedPostRecord = {
  text?: string
  createdAt?: string
  /** awesumgram flag: play the video muted (set from the app). */
  "com.awesumgram.muted"?: boolean
  embed?: {
    $type: string
    images?: Array<{ alt?: string; image?: BlobRef }>
    video?: BlobRef
    alt?: string
  }
}

export type WiggleRecord = {
  text?: string
  createdAt?: string
  /** Single animated WebP — the whole wiggle in one blob. */
  image?: BlobRef
  /** Legacy: per-frame blobs (older records, pre animated-WebP). */
  frames?: Array<{ image?: BlobRef; alt?: string }>
  playback?: {
    fps?: number
    loop?: boolean
    direction?: "forward" | "ping-pong"
  }
  placeholderDataUri?: string
}

export type LiveRecord = {
  text?: string
  createdAt?: string
  /** "live" while broadcasting, "ended" once the stream is torn down. */
  status?: "live" | "ended"
  "com.awesumgram.cfUid"?: string
  "com.awesumgram.playbackUrl"?: string
}

export const blobSrc = (cid?: string): string | undefined =>
  cid ? `/xrpc/com.atproto.sync.getBlob?cid=${cid}` : undefined

export const thumbSrc = (cid?: string, w = 600): string | undefined =>
  cid
    ? `/xrpc/com.awesumgram.image.getThumb?cid=${cid}&w=${w}&format=webp&q=80`
    : undefined

export function PostBody({ record }: { record: FeedPostRecord }) {
  const embed = record.embed
  return (
    <>
      {record.text && <p>{record.text}</p>}
      {embed?.$type === "app.bsky.embed.images" &&
        embed.images?.map((img, i) => {
          const src = thumbSrc(img.image?.ref?.$link, 800)
          if (!src) return null
          return (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={i} src={src} alt={img.alt ?? ""} className="w-full rounded" />
          )
        })}
      {embed?.$type === "app.bsky.embed.video" &&
        (() => {
          const src = blobSrc(embed.video?.ref?.$link)
          if (!src) return null
          return (
            <video
              src={src}
              controls
              playsInline
              muted={record["com.awesumgram.muted"] === true}
              className="w-full rounded"
              aria-label={embed.alt ?? ""}
            />
          )
        })()}
    </>
  )
}

/**
 * Cloudflare Stream player iframe URL, derived from the stored HLS
 * manifest (its host is the account's customer subdomain) + the input
 * uid. The iframe handles cross-browser HLS playback with zero JS deps,
 * for both the live broadcast and its auto-recording afterwards.
 */
const streamIframeSrc = (
  uid?: string,
  playbackUrl?: string,
): string | undefined => {
  if (!uid) return undefined
  let host = "customer-stream.cloudflarestream.com"
  try {
    if (playbackUrl) host = new URL(playbackUrl).host
  } catch {
    /* keep fallback */
  }
  return `https://${host}/${uid}/iframe?autoplay=true&muted=true`
}

export function LiveBody({ record }: { record: LiveRecord }) {
  const live = record.status !== "ended"
  const src = streamIframeSrc(
    record["com.awesumgram.cfUid"],
    record["com.awesumgram.playbackUrl"],
  )
  return (
    <>
      {record.text && <p>{record.text}</p>}
      <div className="relative overflow-hidden rounded">
        <span
          className={`absolute left-2 top-2 z-10 rounded-full px-2 py-0.5 text-xs font-semibold ${
            live ? "bg-red-600 text-white" : "bg-black/60 text-white"
          }`}
        >
          {live ? "● LIVE" : "ended"}
        </span>
        {src ? (
          <iframe
            src={src}
            className="aspect-video w-full"
            allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture;"
            allowFullScreen
            title={record.text || "live stream"}
          />
        ) : (
          <p className="text-muted-foreground p-4 text-sm">stream unavailable</p>
        )}
      </div>
    </>
  )
}

export function WiggleBody({ record }: { record: WiggleRecord }) {
  // New: a single animated WebP — render it as one <img> (Safari 14+ /
  // all modern browsers play animated WebP natively).
  const webpSrc = blobSrc(record.image?.ref?.$link)
  if (webpSrc) {
    return (
      <>
        {record.text && <p>{record.text}</p>}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={webpSrc} alt={record.text ?? ""} className="w-full rounded" />
      </>
    )
  }
  // Legacy: per-frame JS replay (older records, pre animated-WebP).
  const frameSrcs = (record.frames ?? [])
    .map((f) => thumbSrc(f.image?.ref?.$link, 600))
    .filter((s): s is string => Boolean(s))
  if (frameSrcs.length < 2) return null
  return (
    <>
      {record.text && <p>{record.text}</p>}
      <Wiggle
        frames={frameSrcs}
        fps={record.playback?.fps}
        direction={record.playback?.direction}
        placeholderDataUri={record.placeholderDataUri}
        alt={record.text ?? ""}
        className="overflow-hidden rounded"
      />
    </>
  )
}
