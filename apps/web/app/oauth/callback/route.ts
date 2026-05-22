import { callbackHandler } from "@awesumgram/atproto-oauth/http"
import { runtime } from "@/lib/pds"

export const GET = callbackHandler(runtime, { redirectAfter: "/" })
