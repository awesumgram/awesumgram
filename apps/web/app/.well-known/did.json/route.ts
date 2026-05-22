import { didWebHandler } from "@awesumgram/atproto-pds/http"
import { runtime } from "@/lib/pds"

export const GET = didWebHandler(runtime)
