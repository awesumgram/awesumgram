import { handleXrpc } from "@/lib/xrpc-router"

/**
 * Catch-all for the atproto XRPC namespace. The NSID is the single path
 * segment after /xrpc/ (e.g. /xrpc/com.atproto.repo.getRecord); we hand
 * it to the dispatcher in lib/xrpc-router. Reserving the whole /xrpc/*
 * tree keeps framework endpoints from clashing with a consumer's own
 * app routes.
 */
type Ctx = { params: Promise<{ params?: string[] }> }

const nsidOf = async (ctx: Ctx): Promise<string> => {
  const { params } = await ctx.params
  return params?.[0] ?? ""
}

export async function GET(req: Request, ctx: Ctx): Promise<Response> {
  return handleXrpc("GET", await nsidOf(ctx), req)
}

export async function POST(req: Request, ctx: Ctx): Promise<Response> {
  return handleXrpc("POST", await nsidOf(ctx), req)
}

// Video / wiggle ingest can take a while to encode.
export const maxDuration = 60
