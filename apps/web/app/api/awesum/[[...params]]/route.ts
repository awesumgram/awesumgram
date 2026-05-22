import { handleAwesum } from "@/lib/awesum-router"

/**
 * Catch-all for the framework's plain-HTTP API, namespaced under
 * /api/awesum/* so it can never collide with a consumer's own /api/*
 * routes. The path after /api/awesum/ (e.g. "ingest/image", "auth/pair")
 * selects the handler in lib/awesum-router.
 */
type Ctx = { params: Promise<{ params?: string[] }> }

const pathOf = async (ctx: Ctx): Promise<string> => {
  const { params } = await ctx.params
  return (params ?? []).join("/")
}

export async function GET(req: Request, ctx: Ctx): Promise<Response> {
  return handleAwesum("GET", await pathOf(ctx), req)
}

export async function POST(req: Request, ctx: Ctx): Promise<Response> {
  return handleAwesum("POST", await pathOf(ctx), req)
}

export const maxDuration = 60
