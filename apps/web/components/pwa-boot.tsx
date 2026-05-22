"use client"

import { useEffect } from "react"
import { registerServiceWorker } from "@/lib/sw-register"

/**
 * Mount inside <body>. Registers /sw.js on first load. Doesn't render anything.
 */
export function PwaBoot(): null {
  useEffect(() => {
    registerServiceWorker()
  }, [])
  return null
}
