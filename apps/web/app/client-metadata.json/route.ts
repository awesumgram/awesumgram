import { clientMetadataHandler } from "@awesumgram/atproto-oauth/http"
import { runtime } from "@/lib/pds"

export const GET = clientMetadataHandler(runtime)
