"use client"

import { useEffect, useRef, useState } from "react"

export interface WiggleProps {
  /** Image src for each frame, in playback order. */
  readonly frames: ReadonlyArray<string>
  /** Frames per second. */
  readonly fps?: number
  /** "forward" loops 0→N→0; "ping-pong" goes 0→N then N→0 and repeats. */
  readonly direction?: "forward" | "ping-pong"
  /** Optional base64 data-URI shown before frames are loaded. */
  readonly placeholderDataUri?: string
  readonly alt?: string
  readonly className?: string
}

/**
 * Client-side wiggle player. Renders all frames as stacked <img> (preloaded
 * & cached by the browser) and toggles visibility on a timer — no animated
 * webp/gif, so mobile autoplay restrictions don't apply.
 */
export function Wiggle({
  frames,
  fps = 15,
  direction = "ping-pong",
  placeholderDataUri,
  alt = "",
  className,
}: WiggleProps) {
  const [index, setIndex] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const directionRef = useRef<1 | -1>(1)
  const indexRef = useRef(0)

  useEffect(() => {
    if (frames.length < 2) return
    // Reset on every (frames / fps / direction) change. If the array
    // shrank since the last run, `indexRef.current` may now be past the
    // end — leaving every img with visibility:hidden and no frame on
    // screen ("breaks" when frame count or speed changes mid-play).
    indexRef.current = 0
    directionRef.current = 1
    setIndex(0)
    const intervalMs = 1000 / Math.max(1, fps)
    const id = setInterval(() => {
      if (direction === "ping-pong") {
        const next = indexRef.current + directionRef.current
        if (next >= frames.length) {
          directionRef.current = -1
          indexRef.current = Math.max(0, frames.length - 2)
        } else if (next < 0) {
          directionRef.current = 1
          indexRef.current = Math.min(1, frames.length - 1)
        } else {
          indexRef.current = next
        }
      } else {
        indexRef.current = (indexRef.current + 1) % frames.length
      }
      setIndex(indexRef.current)
    }, intervalMs)
    return () => clearInterval(id)
  }, [frames.length, fps, direction])

  if (frames.length === 0) return null

  return (
    <div className={className} style={{ position: "relative", lineHeight: 0 }}>
      {!loaded && placeholderDataUri && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={placeholderDataUri}
          alt=""
          aria-hidden
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            filter: "blur(8px)",
          }}
        />
      )}
      {frames.map((src, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={src}
          src={src}
          alt={i === 0 ? alt : ""}
          onLoad={i === 0 ? () => setLoaded(true) : undefined}
          style={{
            display: "block",
            width: "100%",
            position: i === 0 ? "relative" : "absolute",
            inset: i === 0 ? undefined : 0,
            visibility: i === index ? "visible" : "hidden",
          }}
        />
      ))}
    </div>
  )
}
