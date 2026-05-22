import QRCode from "qrcode"

/**
 * Shown at /setup once the deployment is configured (setupStatus.ready).
 * Two jobs:
 *   1. Lock setup — the editable wizard is no longer reachable here, so a
 *      live site can't be re-bootstrapped by a passer-by.
 *   2. Pair a device — this is keyed to *readiness*, not to finishing the
 *      wizard, so it appears no matter how the env got set (wizard
 *      automation or a manual dashboard paste).
 *
 * The QR encodes a deep link with the public server URL + handle only —
 * NOT a token. There's no web auth session to mint one safely, so the
 * admin password (typed in the app) stays the actual credential. The app
 * scans this to prefill its add-account form.
 */
export async function Configured() {
  const endpoint = (process.env.PDS_SERVICE_ENDPOINT ?? "").replace(/\/$/, "")
  const handle = process.env.PDS_OWNER_HANDLE ?? ""

  const deepLink = `awesumgram://pair?server=${encodeURIComponent(endpoint)}${
    handle ? `&handle=${encodeURIComponent(handle)}` : ""
  }`
  // Rendered as an <img> data URL (no dangerouslySetInnerHTML). The QR
  // payload is operator config, never visitor input.
  const qrDataUrl = await QRCode.toDataURL(deepLink, { margin: 1, width: 240 })

  return (
    <main className="awesum:flex awesum:min-h-screen awesum:items-center awesum:justify-center awesum:bg-black awesum:px-6 awesum:py-12 awesum:text-white">
      <div className="awesum:w-full awesum:max-w-md awesum:text-center">
        <div className="awesum:text-5xl">✅</div>
        <h1 className="awesum:mt-4 awesum:text-2xl awesum:font-bold">
          You&apos;re all set up
        </h1>
        <p className="awesum:mt-2 awesum:text-neutral-400">
          Pair the AwesumGram app to start posting. Open the app → add account
          → scan this:
        </p>

        <div className="awesum:mx-auto awesum:mt-6 awesum:w-fit awesum:rounded-2xl awesum:bg-white awesum:p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qrDataUrl} alt="Pairing QR code" width={240} height={240} />
        </div>

        <div className="awesum:mt-6 awesum:rounded-xl awesum:border awesum:border-neutral-800 awesum:bg-neutral-900 awesum:p-4 awesum:text-left">
          <p className="awesum:text-xs awesum:text-neutral-500">
            Or add it by hand in the app:
          </p>
          <dl className="awesum:mt-2 awesum:space-y-1 awesum:text-sm">
            <div className="awesum:flex awesum:justify-between awesum:gap-3">
              <dt className="awesum:text-neutral-500">server</dt>
              <dd className="awesum:font-mono awesum:text-neutral-200 awesum:break-all">
                {endpoint || "—"}
              </dd>
            </div>
            {handle && (
              <div className="awesum:flex awesum:justify-between awesum:gap-3">
                <dt className="awesum:text-neutral-500">handle</dt>
                <dd className="awesum:font-mono awesum:text-neutral-200">{handle}</dd>
              </div>
            )}
          </dl>
          <p className="awesum:mt-3 awesum:text-xs awesum:text-neutral-500">
            Then enter your admin password — that&apos;s what authorizes the
            device.
          </p>
        </div>

        <p className="awesum:mt-6 awesum:text-xs awesum:text-neutral-600">
          Setup is locked. To change configuration, edit your environment
          variables and redeploy.
        </p>
      </div>
    </main>
  )
}
