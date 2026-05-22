import { setupStatus } from "./setup-status"
import { Wizard } from "./wizard"
import { Configured } from "./configured"

export * from "./setup-status"
export * from "./env-spec"

/**
 * First-run setup wizard. A server component that reads the platform +
 * current env on the server, then hands off to the interactive client
 * Wizard. Mount it on a route and import the package's stylesheet
 * alongside it (`@awesumgram/setup-wizard/styles.css`).
 *
 * Styling ships in this package's own `awesum`-prefixed Tailwind sheet,
 * so it never collides with a consumer's CSS. Persistence is handled by
 * the wizard's server actions: writing `.env` on local, or pushing env +
 * redeploying via the Vercel SDK on Vercel.
 */
export function SetupWizard() {
  const status = setupStatus()
  // Once configured, lock setup: show the pairing screen (server URL +
  // QR), not the editable wizard. Keyed to readiness, so it appears
  // however the env was set (wizard automation or a manual paste).
  if (status.ready) return <Configured />
  // If the deployer set VERCEL_ACCESS_TOKEN as a project env var, the
  // wizard can push env + redeploy with no manual token paste.
  return (
    <Wizard
      platform={status.platform}
      hasVercelToken={Boolean(process.env.VERCEL_ACCESS_TOKEN)}
    />
  )
}
