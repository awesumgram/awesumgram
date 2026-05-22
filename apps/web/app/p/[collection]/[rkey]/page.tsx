import Link from "next/link"
import { notFound } from "next/navigation"
import { Effect, Schema } from "effect"
import { Nsid, Rkey } from "@awesumgram/atproto-primitives/domain"
import { Repo } from "@awesumgram/atproto-pds"
import { runtime } from "@/lib/pds"
import {
  PostBody,
  WiggleBody,
  type FeedPostRecord,
  type WiggleRecord,
} from "@/components/feed-item"

export const dynamic = "force-dynamic"

const WIGGLE_COLLECTION = "com.awesumgram.feed.wiggle"

export default async function PostPage({
  params,
}: {
  params: Promise<{ collection: string; rkey: string }>
}) {
  const { collection, rkey } = await params

  const record = await runtime.runPromise(
    Effect.gen(function* () {
      const repo = yield* Repo
      return yield* repo.getRecord({
        collection: Schema.decodeSync(Nsid)(collection),
        rkey: Schema.decodeSync(Rkey)(rkey),
      })
    }),
  )
  if (!record) notFound()

  const isWiggle = collection === WIGGLE_COLLECTION
  const r = record as { text?: string; createdAt?: string }

  return (
    <main className="mx-auto max-w-2xl p-6">
      <Link href="/" className="text-muted-foreground mb-6 inline-block text-sm hover:text-foreground">
        ← awesumgram
      </Link>
      <article className="border-border space-y-3 rounded-lg border p-4">
        <div className="text-muted-foreground flex justify-between text-xs">
          <span>
            {isWiggle ? "🌀 " : ""}
            {rkey}
          </span>
          {r.createdAt && (
            <time dateTime={r.createdAt}>{new Date(r.createdAt).toLocaleString()}</time>
          )}
        </div>
        {isWiggle ? (
          <WiggleBody record={record as WiggleRecord} />
        ) : (
          <PostBody record={record as FeedPostRecord} />
        )}
        <p className="text-muted-foreground font-mono text-xs">{collection}</p>
      </article>
    </main>
  )
}
