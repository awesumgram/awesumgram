"use server"

/**
 * Persistence for the wizard. Two worlds:
 *
 *   LOCAL  — write/merge a real `.env` file on disk. The operator's own
 *            machine, so no auth gate beyond "you're on localhost".
 *   VERCEL — you can't mutate runtime env on Vercel, so we use the
 *            official SDK with a token the user pastes in: upsert every
 *            var on the project, then (only when the wizard is finished)
 *            trigger a redeploy and let the client poll readiness.
 *
 * Everything returns a plain discriminated result so the client can show
 * friendly success/error states instead of throwing.
 */

import { promises as fs } from "node:fs"
import path from "node:path"
import { ALL_KNOWN_KEYS } from "./env-spec"

export type ActionResult<T = undefined> =
  | ({ ok: true } & (T extends undefined ? object : { data: T }))
  | { ok: false; error: string }

const VERCEL_TARGETS = ["production", "preview", "development"] as const

/** Keep only keys we recognize and that have a non-empty value. */
const sanitize = (vars: Record<string, string>): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(vars)) {
    if (ALL_KNOWN_KEYS.has(k) && typeof v === "string" && v.trim().length > 0) {
      out[k] = v.trim()
    }
  }
  return out
}

const quote = (value: string): string =>
  `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`

/**
 * Merge vars into `.env` at the project root, preserving lines we don't
 * manage and overwriting keys we do. Never logs values.
 */
export async function persistLocal(
  vars: Record<string, string>,
): Promise<ActionResult> {
  try {
    const clean = sanitize(vars)
    const envPath = path.join(process.cwd(), ".env")

    let existing = ""
    try {
      existing = await fs.readFile(envPath, "utf8")
    } catch {
      existing = ""
    }

    const managed = new Set(Object.keys(clean))
    const kept = existing
      .split("\n")
      .filter((line) => {
        const m = line.match(/^\s*([A-Z0-9_]+)\s*=/)
        return !(m && managed.has(m[1]!))
      })

    const written = Object.entries(clean).map(([k, v]) => `${k}=${quote(v)}`)
    const body = [...kept.filter((l) => l.trim().length > 0), ...written].join("\n") + "\n"

    await fs.writeFile(envPath, body, "utf8")
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

const vercelClient = async (token: string) => {
  // Prefer an explicitly-pasted token; otherwise use VERCEL_ACCESS_TOKEN
  // if the deployer set it as a project env var — then the wizard can
  // self-modify the deployment with no manual paste.
  const bearerToken = token || process.env.VERCEL_ACCESS_TOKEN
  if (!bearerToken) {
    throw new Error(
      "No Vercel token — paste one, or set VERCEL_ACCESS_TOKEN in your project's environment variables.",
    )
  }
  const { Vercel } = await import("@vercel/sdk")
  return new Vercel({ bearerToken })
}

const teamId = (): string | undefined => process.env.VERCEL_TEAM_ID || undefined

/** Upsert every collected var onto the Vercel project. No redeploy yet. */
export async function pushVercelEnv(
  token: string,
  vars: Record<string, string>,
): Promise<ActionResult> {
  try {
    const clean = sanitize(vars)
    const idOrName = process.env.VERCEL_PROJECT_ID
    if (!idOrName) {
      return { ok: false, error: "VERCEL_PROJECT_ID not available in this environment." }
    }
    const vercel = await vercelClient(token)
    await vercel.projects.createProjectEnv({
      idOrName,
      upsert: "true",
      teamId: teamId(),
      requestBody: Object.entries(clean).map(([key, value]) => ({
        key,
        value,
        type: "encrypted" as const,
        target: [...VERCEL_TARGETS],
      })),
    })
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

/**
 * Kick a production redeploy so the freshly pushed env vars take effect.
 * Provider-agnostic: we find the project's latest deployment and redeploy
 * it by id (no fragile git-source reconstruction). Returns the new
 * deployment id to poll. Only call this once the wizard is complete.
 */
export async function triggerVercelDeploy(
  token: string,
): Promise<ActionResult<{ id: string; url: string }>> {
  try {
    const project = process.env.VERCEL_PROJECT_ID
    const name = process.env.VERCEL_GIT_REPO_SLUG || "awesumgram"
    if (!project) {
      return { ok: false, error: "VERCEL_PROJECT_ID not available in this environment." }
    }
    const vercel = await vercelClient(token)

    const list = await vercel.deployments.getDeployments({
      projectId: project,
      limit: 1,
      teamId: teamId(),
    })
    const latest = list.deployments[0]
    if (!latest) {
      return {
        ok: false,
        error: "No prior deployment to redeploy — push to git once, then re-run setup.",
      }
    }

    const result = await vercel.deployments.createDeployment({
      teamId: teamId(),
      requestBody: {
        name,
        project,
        target: "production",
        deploymentId: latest.uid,
      },
    })
    return { ok: true, data: { id: String(result.id), url: result.url } }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

/** Poll a deployment's readiness. Client calls this on an interval. */
export async function getVercelDeploymentState(
  token: string,
  id: string,
): Promise<ActionResult<{ state: string; url: string }>> {
  try {
    const vercel = await vercelClient(token)
    const result = await vercel.deployments.getDeployment({
      idOrUrl: id,
      teamId: teamId(),
    })
    return {
      ok: true,
      data: { state: result.readyState ?? "UNKNOWN", url: result.url ?? "" },
    }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}
