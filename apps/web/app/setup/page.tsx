import { SetupWizard } from "@awesumgram/setup-wizard"
import "@awesumgram/setup-wizard/styles.css"

// Setup state depends on runtime env (present at request time on Vercel),
// so never statically prerender this route.
export const dynamic = "force-dynamic"

export default function SetupPage() {
  return <SetupWizard />
}
