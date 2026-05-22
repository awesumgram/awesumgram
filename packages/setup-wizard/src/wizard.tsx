"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  persistLocal,
  pushVercelEnv,
  triggerVercelDeploy,
  getVercelDeploymentState,
} from "./actions"
import {
  DATABASE_FIELDS,
  IDENTITY_FIELDS,
  PROVIDERS,
  deriveDid,
  type FieldSpec,
  type ProviderSpec,
} from "./env-spec"
import {
  ENTROPY_TARGET,
  deriveSecret,
  friendlyPassword,
  randomSecret,
  type EntropySample,
} from "./entropy"
type Platform = "vercel" | "local"
type Values = Record<string, string>

interface StepDef {
  readonly id: string
  readonly title: string
}

const STEPS: ReadonlyArray<StepDef> = [
  { id: "welcome", title: "Welcome" },
  { id: "identity", title: "You" },
  { id: "secrets", title: "Keys" },
  { id: "database", title: "Storage" },
  { id: "providers", title: "Connect" },
  { id: "finish", title: "Launch" },
]

export function Wizard({
  platform,
  hasVercelToken = false,
}: {
  platform: Platform
  hasVercelToken?: boolean
}) {
  const [step, setStep] = useState(0)
  const [values, setValues] = useState<Values>({})
  const [blocked, setBlocked] = useState(false)

  const set = useCallback((key: string, value: string) => {
    setValues((v) => ({ ...v, [key]: value }))
  }, [])

  // Prefill the site address + handle from where the wizard is being
  // served — the deploy already knows its own URL. On a *.vercel.app
  // domain, setup is impossible (you don't control identity on a domain
  // Vercel owns), so block it outright and tell them to add a real one.
  useEffect(() => {
    if (typeof window === "undefined") return
    const { origin, host } = window.location
    if (/(^|\.)vercel\.app$/i.test(host)) {
      setBlocked(true)
      return
    }
    setValues((v) => ({
      ...v,
      PDS_SERVICE_ENDPOINT: v.PDS_SERVICE_ENDPOINT || origin,
      PDS_OWNER_HANDLE: v.PDS_OWNER_HANDLE || host,
    }))
  }, [])

  const next = useCallback(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), [])
  const back = useCallback(() => setStep((s) => Math.max(s - 1, 0)), [])

  // A persistent secp256k1 signing key (random 32-byte hex). Generated
  // once so the PDS DID document stays stable across serverless cold
  // starts — without it, every restart mints an ephemeral key and the
  // identity isn't verifiable. (PDS_PRIVATE_KEY is read as hex.)
  const pdsPrivateKey = useRef(randomSecret())

  const finalVars = useMemo<Values>(() => {
    const did = deriveDid(values.PDS_SERVICE_ENDPOINT ?? "")
    return {
      ...values,
      PDS_PRIVATE_KEY: pdsPrivateKey.current,
      ...(did ? { PDS_OWNER_DID: did } : {}),
    }
  }, [values])

  // All hooks must run unconditionally — only branch on `blocked` after.
  if (blocked) return <DomainBlocked />

  const current = STEPS[step]!

  return (
    <main className="awesum:min-h-screen awesum:bg-gradient-to-b awesum:from-neutral-950 awesum:to-black awesum:text-white">
      <div className="awesum:mx-auto awesum:flex awesum:min-h-screen awesum:max-w-xl awesum:flex-col awesum:px-6 awesum:py-10">
        <Progress step={step} />

        <div key={current.id} className="awesum-rise awesum:mt-8 awesum:flex-1">
          {current.id === "welcome" && <Welcome platform={platform} />}
          {current.id === "identity" && (
            <FieldStep
              heading="Who are you?"
              sub="This is your identity on the network."
              fields={IDENTITY_FIELDS}
              platform={platform}
              values={values}
              set={set}
              footnote={
                values.PDS_SERVICE_ENDPOINT
                  ? `Your ID will be ${deriveDid(values.PDS_SERVICE_ENDPOINT) || "…"}`
                  : undefined
              }
            />
          )}
          {current.id === "secrets" && (
            <SecretsStep values={values} set={set} />
          )}
          {current.id === "database" && (
            <FieldStep
              heading="Where does it live?"
              sub="Your posts and media need a home."
              fields={DATABASE_FIELDS}
              platform={platform}
              values={values}
              set={set}
              footnote={
                platform === "vercel"
                  ? "Media storage: connect a Blob store under Vercel → Storage. The token is added for you automatically — nothing to paste here."
                  : undefined
              }
            />
          )}
          {current.id === "providers" && (
            <ProvidersStep values={values} set={set} />
          )}
          {current.id === "finish" && (
            <FinishStep platform={platform} vars={finalVars} hasVercelToken={hasVercelToken} />
          )}
        </div>

        {current.id !== "finish" && (
          <div className="awesum:mt-8 awesum:flex awesum:items-center awesum:justify-between">
            <button
              onClick={back}
              disabled={step === 0}
              className="awesum:rounded-full awesum:px-5 awesum:py-2.5 awesum:text-sm awesum:text-neutral-400 awesum:transition hover:awesum:text-white disabled:awesum:opacity-0"
            >
              Back
            </button>
            <button
              onClick={next}
              className="awesum:rounded-full awesum:bg-white awesum:px-7 awesum:py-2.5 awesum:text-sm awesum:font-semibold awesum:text-black awesum:transition hover:awesum:scale-105 active:awesum:scale-95"
            >
              {step === 0 ? "Let's go" : "Next"}
            </button>
          </div>
        )}
      </div>
    </main>
  )
}

function DomainBlocked() {
  return (
    <main className="awesum:flex awesum:min-h-screen awesum:items-center awesum:justify-center awesum:bg-black awesum:px-6 awesum:text-white">
      <div className="awesum:max-w-md awesum:text-center">
        <div className="awesum:text-6xl">🚧</div>
        <h1 className="awesum:mt-5 awesum:text-2xl awesum:font-bold">
          Add a custom domain first
        </h1>
        <p className="awesum:mt-3 awesum:text-neutral-400">
          awesumgram can&apos;t be set up on a{" "}
          <span className="awesum:font-mono awesum:text-neutral-200">.vercel.app</span>{" "}
          address — your identity lives at your own domain, and Vercel owns that
          one. Add a domain you control in your Vercel project, then open{" "}
          <span className="awesum:font-mono awesum:text-neutral-200">/setup</span>{" "}
          there.
        </p>
        <a
          href="https://vercel.com/docs/projects/domains/add-a-domain"
          target="_blank"
          rel="noreferrer"
          className="awesum:mt-6 awesum:inline-block awesum:text-sm awesum:text-amber-400 hover:awesum:text-amber-300"
        >
          how to add a domain ↗
        </a>
      </div>
    </main>
  )
}

function Progress({ step }: { step: number }) {
  return (
    <div className="awesum:flex awesum:items-center awesum:gap-2">
      {STEPS.map((s, i) => (
        <div key={s.id} className="awesum:flex awesum:flex-1 awesum:flex-col awesum:gap-1.5">
          <div
            className={`awesum:h-1 awesum:rounded-full awesum:transition-all awesum:duration-500 ${
              i <= step ? "awesum:bg-white" : "awesum:bg-neutral-800"
            }`}
          />
          <span
            className={`awesum:text-[10px] awesum:uppercase awesum:tracking-wide awesum:transition ${
              i === step ? "awesum:text-white" : "awesum:text-neutral-600"
            }`}
          >
            {s.title}
          </span>
        </div>
      ))}
    </div>
  )
}

function Welcome({ platform }: { platform: Platform }) {
  return (
    <div className="awesum:flex awesum:flex-col awesum:items-center awesum:text-center">
      <div className="awesum-float awesum:text-7xl">📷</div>
      <h1 className="awesum:mt-6 awesum:text-3xl awesum:font-bold awesum:tracking-tight">
        Let&apos;s set up your awesumgram
      </h1>
      <p className="awesum:mt-3 awesum:max-w-sm awesum:text-neutral-400">
        Your own little corner of the internet for photos, wiggles, and video —
        that you fully own. This takes about two minutes. No jargon, promise.
      </p>
      <span className="awesum:mt-6 awesum:rounded-full awesum:border awesum:border-neutral-800 awesum:px-3 awesum:py-1 awesum:text-xs awesum:text-neutral-500">
        running on {platform === "vercel" ? "Vercel" : "your machine"}
      </span>
    </div>
  )
}

function Field({
  field,
  value,
  onChange,
}: {
  field: FieldSpec
  value: string
  onChange: (v: string) => void
}) {
  const [reveal, setReveal] = useState(false)
  const masked = (field.kind === "password" || field.kind === "secret") && !reveal
  return (
    <label className="awesum:block">
      <div className="awesum:flex awesum:items-center awesum:justify-between">
        <span className="awesum:text-sm awesum:font-medium awesum:text-neutral-200">
          {field.label}
          {field.optional && (
            <span className="awesum:ml-1.5 awesum:text-xs awesum:text-neutral-500">
              optional
            </span>
          )}
        </span>
        {(field.kind === "password" || field.kind === "secret") && (
          <button
            type="button"
            onClick={() => setReveal((r) => !r)}
            className="awesum:text-xs awesum:text-neutral-500 hover:awesum:text-neutral-300"
          >
            {reveal ? "hide" : "show"}
          </button>
        )}
      </div>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={field.placeholder}
        type={masked ? "password" : field.kind === "url" ? "url" : "text"}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className="awesum:mt-1.5 awesum:w-full awesum:rounded-xl awesum:border awesum:border-neutral-800 awesum:bg-neutral-900 awesum:px-4 awesum:py-3 awesum:text-white awesum:outline-none awesum:transition focus:awesum:border-neutral-500"
      />
      {field.help && (
        <p className="awesum:mt-1.5 awesum:text-xs awesum:text-neutral-500">{field.help}</p>
      )}
    </label>
  )
}

function FieldStep({
  heading,
  sub,
  fields,
  platform,
  values,
  set,
  footnote,
}: {
  heading: string
  sub: string
  fields: ReadonlyArray<FieldSpec>
  platform: Platform
  values: Values
  set: (k: string, v: string) => void
  footnote?: string
}) {
  const visible = fields.filter((f) => !f.platform || f.platform === platform)
  return (
    <div>
      <h2 className="awesum:text-2xl awesum:font-bold">{heading}</h2>
      <p className="awesum:mt-1 awesum:text-neutral-400">{sub}</p>
      <div className="awesum:mt-6 awesum:space-y-5">
        {visible.map((f) => (
          <Field key={f.key} field={f} value={values[f.key] ?? ""} onChange={(v) => set(f.key, v)} />
        ))}
      </div>
      {footnote && (
        <p className="awesum:mt-5 awesum:rounded-xl awesum:bg-neutral-900 awesum:px-4 awesum:py-3 awesum:font-mono awesum:text-xs awesum:text-neutral-400">
          {footnote}
        </p>
      )}
    </div>
  )
}

function SecretsStep({ values, set }: { values: Values; set: (k: string, v: string) => void }) {
  return (
    <div>
      <h2 className="awesum:text-2xl awesum:font-bold">Your secret keys</h2>
      <p className="awesum:mt-1 awesum:text-neutral-400">
        Two things keep your account safe. We&apos;ll make them with you.
      </p>

      <div className="awesum:mt-6">
        <div className="awesum:flex awesum:items-center awesum:justify-between">
          <span className="awesum:text-sm awesum:font-medium awesum:text-neutral-200">
            Admin password
          </span>
          <button
            type="button"
            onClick={() => set("ADMIN_PASSWORD", friendlyPassword())}
            className="awesum:text-xs awesum:text-amber-400 hover:awesum:text-amber-300"
          >
            ✨ suggest one
          </button>
        </div>
        <input
          value={values.ADMIN_PASSWORD ?? ""}
          onChange={(e) => set("ADMIN_PASSWORD", e.target.value)}
          placeholder="something only you know"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="awesum:mt-1.5 awesum:w-full awesum:rounded-xl awesum:border awesum:border-neutral-800 awesum:bg-neutral-900 awesum:px-4 awesum:py-3 awesum:font-mono awesum:text-white awesum:outline-none focus:awesum:border-neutral-500"
        />
        <p className="awesum:mt-1.5 awesum:text-xs awesum:text-neutral-500">
          You&apos;ll type this into the app once to connect it. Write it down.
        </p>
      </div>

      <div className="awesum:mt-8">
        <span className="awesum:text-sm awesum:font-medium awesum:text-neutral-200">
          Signing key
        </span>
        <p className="awesum:mt-0.5 awesum:text-xs awesum:text-neutral-500">
          Wiggle your cursor in the box to forge it. (We&apos;ll mix in real
          randomness too.)
        </p>
        <EntropyForge
          done={Boolean(values.ADMIN_SESSION_SECRET)}
          onForged={(secret) => set("ADMIN_SESSION_SECRET", secret)}
        />
      </div>
    </div>
  )
}

function EntropyForge({
  done,
  onForged,
}: {
  done: boolean
  onForged: (secret: string) => void
}) {
  const samples = useRef<EntropySample[]>([])
  const [progress, setProgress] = useState(0)
  const forging = useRef(false)

  const onMove = useCallback(
    (x: number, y: number) => {
      if (done || forging.current) return
      samples.current.push({ x, y, t: performance.now() })
      const p = Math.min(samples.current.length / ENTROPY_TARGET, 1)
      setProgress(p)
      if (p >= 1) {
        forging.current = true
        void deriveSecret(samples.current).then(onForged)
      }
    },
    [done, onForged],
  )

  const pct = Math.round((done ? 1 : progress) * 100)

  return (
    <div className="awesum:mt-3">
      <div
        onPointerMove={(e) => onMove(e.clientX, e.clientY)}
        className={`awesum:relative awesum:flex awesum:h-40 awesum:items-center awesum:justify-center awesum:overflow-hidden awesum:rounded-2xl awesum:border awesum:transition ${
          done
            ? "awesum:border-green-500/40 awesum:bg-green-500/5"
            : "awesum:cursor-crosshair awesum:border-amber-500/40 awesum:bg-amber-500/5"
        }`}
      >
        <div
          className="awesum:absolute awesum:inset-x-0 awesum:bottom-0 awesum:bg-gradient-to-t awesum:from-amber-500/30 awesum:to-transparent awesum:transition-all awesum:duration-200"
          style={{ height: `${pct}%` }}
        />
        <div className="awesum:relative awesum:text-center">
          {done ? (
            <>
              <div className="awesum:text-3xl">🔑</div>
              <p className="awesum:mt-1 awesum:text-sm awesum:font-medium awesum:text-green-400">
                Key forged
              </p>
            </>
          ) : (
            <>
              <div className="awesum-pulse awesum:text-3xl">🌀</div>
              <p className="awesum:mt-1 awesum:text-sm awesum:text-amber-300">{pct}%</p>
            </>
          )}
        </div>
      </div>
      {!done && (
        <button
          type="button"
          onClick={() => onForged(randomSecret())}
          className="awesum:mt-2 awesum:text-xs awesum:text-neutral-500 hover:awesum:text-neutral-300"
        >
          or just generate one for me
        </button>
      )}
    </div>
  )
}

function ProvidersStep({ values, set }: { values: Values; set: (k: string, v: string) => void }) {
  return (
    <div>
      <h2 className="awesum:text-2xl awesum:font-bold">Connect your other apps</h2>
      <p className="awesum:mt-1 awesum:text-neutral-400">
        Totally optional. Cross-post everywhere from one place. Add these now or
        later.
      </p>
      <div className="awesum:mt-6 awesum:space-y-3">
        {PROVIDERS.map((p) => (
          <ProviderCard key={p.id} provider={p} values={values} set={set} />
        ))}
      </div>
    </div>
  )
}

function ProviderCard({
  provider,
  values,
  set,
}: {
  provider: ProviderSpec
  values: Values
  set: (k: string, v: string) => void
}) {
  const connected = Boolean(values[provider.gate])
  const [open, setOpen] = useState(false)
  return (
    <div className="awesum:rounded-2xl awesum:border awesum:border-neutral-800 awesum:bg-neutral-900/60">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="awesum:flex awesum:w-full awesum:items-center awesum:gap-3 awesum:px-4 awesum:py-3.5 awesum:text-left"
      >
        <span className="awesum:text-2xl">{provider.icon}</span>
        <span className="awesum:flex-1">
          <span className="awesum:block awesum:font-medium">{provider.name}</span>
          <span className="awesum:block awesum:text-xs awesum:text-neutral-500">
            {provider.blurb}
          </span>
        </span>
        {connected && (
          <span className="awesum:rounded-full awesum:bg-green-500/15 awesum:px-2 awesum:py-0.5 awesum:text-xs awesum:text-green-400">
            linked
          </span>
        )}
        <span className="awesum:text-neutral-500">{open ? "−" : "+"}</span>
      </button>
      {open && (
        <div className="awesum-rise awesum:space-y-4 awesum:border-t awesum:border-neutral-800 awesum:px-4 awesum:py-4">
          {provider.fields.map((f) => (
            <Field key={f.key} field={f} value={values[f.key] ?? ""} onChange={(v) => set(f.key, v)} />
          ))}
          {provider.docsUrl && (
            <a
              href={provider.docsUrl}
              target="_blank"
              rel="noreferrer"
              className="awesum:inline-block awesum:text-xs awesum:text-amber-400 hover:awesum:text-amber-300"
            >
              where do I find these? ↗
            </a>
          )}
        </div>
      )}
    </div>
  )
}

const envBlock = (vars: Values): string =>
  Object.entries(vars)
    .filter(([, v]) => v && v.trim().length > 0)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n")

function FinishStep({
  platform,
  vars,
  hasVercelToken,
}: {
  platform: Platform
  vars: Values
  hasVercelToken: boolean
}) {
  if (platform === "local") return <FinishLocal vars={vars} />
  return <FinishVercel vars={vars} hasVercelToken={hasVercelToken} />
}

function CopyBlock({ vars }: { vars: Values }) {
  const [copied, setCopied] = useState(false)
  const block = envBlock(vars)
  return (
    <div className="awesum:mt-4">
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard.writeText(block).then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          })
        }}
        className="awesum:text-xs awesum:text-neutral-400 hover:awesum:text-white"
      >
        {copied ? "copied!" : "copy as .env (manual fallback)"}
      </button>
      <pre className="awesum:mt-2 awesum:max-h-40 awesum:overflow-auto awesum:rounded-xl awesum:bg-black awesum:p-3 awesum:font-mono awesum:text-[11px] awesum:text-neutral-500">
        {block}
      </pre>
    </div>
  )
}

function FinishLocal({ vars }: { vars: Values }) {
  const [phase, setPhase] = useState<"idle" | "saving" | "done" | "error">("idle")
  const [error, setError] = useState("")
  return (
    <div>
      <h2 className="awesum:text-2xl awesum:font-bold">Ready to launch 🚀</h2>
      <p className="awesum:mt-1 awesum:text-neutral-400">
        We&apos;ll write everything to your <code className="awesum:text-neutral-300">.env</code>{" "}
        file. Then just restart the dev server.
      </p>

      {phase === "done" ? (
        <div className="awesum:mt-6 awesum:rounded-2xl awesum:border awesum:border-green-500/40 awesum:bg-green-500/5 awesum:p-5">
          <p className="awesum:font-medium awesum:text-green-400">✅ Saved to .env</p>
          <p className="awesum:mt-1 awesum:text-sm awesum:text-neutral-300">
            Restart your dev server, then open the app → add account with your
            site address + admin password.
          </p>
        </div>
      ) : (
        <button
          type="button"
          disabled={phase === "saving"}
          onClick={() => {
            setPhase("saving")
            void persistLocal(vars).then((r) => {
              if (r.ok) setPhase("done")
              else {
                setError(r.error)
                setPhase("error")
              }
            })
          }}
          className="awesum:mt-6 awesum:w-full awesum:rounded-full awesum:bg-white awesum:px-6 awesum:py-3.5 awesum:font-semibold awesum:text-black awesum:transition hover:awesum:scale-[1.02] active:awesum:scale-95 disabled:awesum:opacity-60"
        >
          {phase === "saving" ? "Saving…" : "Write .env & finish"}
        </button>
      )}
      {phase === "error" && (
        <p className="awesum:mt-3 awesum:text-sm awesum:text-red-400">{error}</p>
      )}
      <CopyBlock vars={vars} />
    </div>
  )
}

type DeployPhase = "idle" | "pushing" | "deploying" | "polling" | "ready" | "error"

function FinishVercel({
  vars,
  hasVercelToken,
}: {
  vars: Values
  hasVercelToken: boolean
}) {
  const [token, setToken] = useState("")
  const [phase, setPhase] = useState<DeployPhase>("idle")
  const [state, setState] = useState("")
  const [error, setError] = useState("")
  const [url, setUrl] = useState("")

  const poll = useCallback(
    (id: string) => {
      setPhase("polling")
      const tick = () => {
        void getVercelDeploymentState(token, id).then((r) => {
          if (!r.ok) {
            setError(r.error)
            setPhase("error")
            return
          }
          setState(r.data.state)
          if (r.data.url) setUrl(r.data.url)
          if (r.data.state === "READY") setPhase("ready")
          else if (r.data.state === "ERROR" || r.data.state === "CANCELED") {
            setError(`deployment ${r.data.state.toLowerCase()}`)
            setPhase("error")
          } else setTimeout(tick, 3000)
        })
      }
      tick()
    },
    [token],
  )

  const launch = useCallback(() => {
    setError("")
    setPhase("pushing")
    void pushVercelEnv(token, vars).then((r) => {
      if (!r.ok) {
        setError(r.error)
        setPhase("error")
        return
      }
      setPhase("deploying")
      void triggerVercelDeploy(token).then((d) => {
        if (!d.ok) {
          setError(d.error)
          setPhase("error")
          return
        }
        poll(d.data.id)
      })
    })
  }, [token, vars, poll])

  const busy = phase === "pushing" || phase === "deploying" || phase === "polling"

  return (
    <div>
      <h2 className="awesum:text-2xl awesum:font-bold">Ready to launch 🚀</h2>
      <p className="awesum:mt-1 awesum:text-neutral-400">
        {hasVercelToken
          ? "Your project has a VERCEL_ACCESS_TOKEN, so we'll save your settings and redeploy for you — just hit the button."
          : "Paste a Vercel access token and we'll save your settings and redeploy for you — no dashboard digging."}
      </p>

      {phase === "ready" ? (
        <div className="awesum:mt-6 awesum:rounded-2xl awesum:border awesum:border-green-500/40 awesum:bg-green-500/5 awesum:p-5">
          <p className="awesum:font-medium awesum:text-green-400">✅ You&apos;re live</p>
          <p className="awesum:mt-1 awesum:text-sm awesum:text-neutral-300">
            Deployment is ready{url ? "" : ""}. Open the app → add account with
            your site address + admin password.
          </p>
          {url && (
            <a
              href={`https://${url}`}
              target="_blank"
              rel="noreferrer"
              className="awesum:mt-2 awesum:inline-block awesum:text-sm awesum:text-amber-400 hover:awesum:text-amber-300"
            >
              visit your site ↗
            </a>
          )}
        </div>
      ) : (
        <>
          <label className="awesum:mt-6 awesum:block">
            <span className="awesum:text-sm awesum:font-medium awesum:text-neutral-200">
              Vercel access token
              {hasVercelToken && (
                <span className="awesum:ml-1.5 awesum:text-xs awesum:text-neutral-500">
                  optional — overrides VERCEL_ACCESS_TOKEN
                </span>
              )}
            </span>
            <input
              value={token}
              onChange={(e) => setToken(e.target.value)}
              type="password"
              placeholder={hasVercelToken ? "leave blank to use your project token" : "vercel_..."}
              className="awesum:mt-1.5 awesum:w-full awesum:rounded-xl awesum:border awesum:border-neutral-800 awesum:bg-neutral-900 awesum:px-4 awesum:py-3 awesum:font-mono awesum:text-white awesum:outline-none focus:awesum:border-neutral-500"
            />
            <a
              href="https://vercel.com/account/tokens"
              target="_blank"
              rel="noreferrer"
              className="awesum:mt-1.5 awesum:inline-block awesum:text-xs awesum:text-amber-400 hover:awesum:text-amber-300"
            >
              create a token ↗
            </a>
          </label>

          <button
            type="button"
            disabled={(!token && !hasVercelToken) || busy}
            onClick={launch}
            className="awesum:mt-5 awesum:w-full awesum:rounded-full awesum:bg-white awesum:px-6 awesum:py-3.5 awesum:font-semibold awesum:text-black awesum:transition hover:awesum:scale-[1.02] active:awesum:scale-95 disabled:awesum:opacity-50"
          >
            {phase === "pushing"
              ? "Saving settings…"
              : phase === "deploying"
                ? "Starting deploy…"
                : phase === "polling"
                  ? `Deploying… ${state.toLowerCase() || ""}`
                  : "Save & deploy"}
          </button>
          {busy && (
            <div className="awesum:mt-4 awesum:flex awesum:items-center awesum:gap-3 awesum:text-sm awesum:text-neutral-400">
              <span className="awesum-spin">◌</span>
              <span>This can take a minute. Hang tight.</span>
            </div>
          )}
        </>
      )}

      {phase === "error" && (
        <p className="awesum:mt-3 awesum:text-sm awesum:text-red-400">
          {error}. You can still copy the settings below and add them manually.
        </p>
      )}
      <CopyBlock vars={vars} />
    </div>
  )
}
