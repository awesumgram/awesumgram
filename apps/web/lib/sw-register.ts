export const registerServiceWorker = (): void => {
  if (typeof window === "undefined") return
  if (!("serviceWorker" in navigator)) return
  // Defer to after first paint so SW work doesn't fight initial render.
  const register = () => {
    navigator.serviceWorker.register("/sw.js").catch((err) => {
      // eslint-disable-next-line no-console
      console.warn("[sw] register failed", err)
    })
  }
  if (document.readyState === "complete") register()
  else window.addEventListener("load", register, { once: true })
}
