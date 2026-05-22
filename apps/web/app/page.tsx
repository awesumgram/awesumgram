import { redirect } from "next/navigation"
import { Effect, Schema } from "effect"
import { Nsid, type Rkey } from "@awesumgram/atproto-primitives/domain"
import { Repo } from "@awesumgram/atproto-pds"
import { setupStatus } from "@awesumgram/setup-wizard"
import { runtime } from "@/lib/pds"
import { getVisitorSession, type VisitorSession } from "@/lib/visitor"
import {
  LiveBody,
  PostBody,
  WiggleBody,
  type FeedPostRecord,
  type LiveRecord,
  type WiggleRecord,
} from "@/components/feed-item"

export const dynamic = "force-dynamic"

const POST_COLLECTION = Schema.decodeSync(Nsid)("app.bsky.feed.post")
const WIGGLE_COLLECTION = Schema.decodeSync(Nsid)("com.awesumgram.feed.wiggle")
const LIVE_COLLECTION = Schema.decodeSync(Nsid)("com.awesumgram.feed.live")

type FeedItem =
  | { kind: "post"; rkey: Rkey; collection: string; createdAt: string; record: FeedPostRecord }
  | { kind: "wiggle"; rkey: Rkey; collection: string; createdAt: string; record: WiggleRecord }
  | { kind: "live"; rkey: Rkey; collection: string; createdAt: string; record: LiveRecord }

const listFeed = (): Promise<FeedItem[]> =>
  runtime.runPromise(
    Effect.gen(function* () {
      const repo = yield* Repo
      const [posts, wiggles, lives] = yield* Effect.all(
        [
          repo.listRecords({ collection: POST_COLLECTION, limit: 100 }),
          repo.listRecords({ collection: WIGGLE_COLLECTION, limit: 100 }),
          repo.listRecords({ collection: LIVE_COLLECTION, limit: 100 }),
        ],
        { concurrency: "unbounded" },
      )
      const items: FeedItem[] = [
        ...posts.records.map((p): FeedItem => {
          const record = p.record as FeedPostRecord
          return {
            kind: "post",
            rkey: p.rkey,
            collection: POST_COLLECTION,
            createdAt: record.createdAt ?? "",
            record,
          }
        }),
        ...wiggles.records.map((w): FeedItem => {
          const record = w.record as WiggleRecord
          return {
            kind: "wiggle",
            rkey: w.rkey,
            collection: WIGGLE_COLLECTION,
            createdAt: record.createdAt ?? "",
            record,
          }
        }),
        ...lives.records.map((l): FeedItem => {
          const record = l.record as LiveRecord
          return {
            kind: "live",
            rkey: l.rkey,
            collection: LIVE_COLLECTION,
            createdAt: record.createdAt ?? "",
            record,
          }
        }),
      ]
      items.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      return items
    }),
  )

export default async function Page() {
  // A fresh deploy has no DB/identity yet — sending the feed query into a
  // half-built runtime hard-crashes on the missing LIBSQL_URL. Until the
  // bootstrap env is present (read from process.env, which on Vercel
  // reflects the deployment's configured vars), route to the wizard.
  if (!setupStatus().ready) redirect("/setup")

  const [items, visitor] = await Promise.all([listFeed(), getVisitorSession()])

  return (
    <main className="mx-auto max-w-2xl p-6">
      <div className="mb-8 flex items-baseline justify-between">
        <h1 className="text-3xl font-semibold">awesumgram</h1>
        <VisitorBadge visitor={visitor} />
      </div>

      {items.length === 0 ? (
        <p className="text-muted-foreground">No posts yet.</p>
      ) : (
        <ul className="space-y-6">
          {items.map((item) => (
            <li
              key={`${item.kind}:${item.rkey}`}
              className="border-border space-y-2 rounded-lg border p-4"
            >
              <div className="text-muted-foreground flex justify-between text-xs">
                <a
                  href={`/p/${item.collection}/${item.rkey}`}
                  className="hover:text-foreground"
                >
                  {item.kind === "wiggle" ? "🌀 " : item.kind === "live" ? "🔴 " : ""}
                  {item.rkey}
                </a>
                {item.createdAt && (
                  <time dateTime={item.createdAt}>
                    {new Date(item.createdAt).toLocaleString()}
                  </time>
                )}
              </div>
              {item.kind === "post" ? (
                <PostBody record={item.record} />
              ) : item.kind === "wiggle" ? (
                <WiggleBody record={item.record} />
              ) : (
                <LiveBody record={item.record} />
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}

function VisitorBadge({ visitor }: { visitor: VisitorSession | null }) {
  if (visitor) {
    return (
      <div className="text-muted-foreground text-xs">
        signed in as <code className="font-mono">{visitor.did}</code>
      </div>
    )
  }
  return (
    <form action="/oauth/login" method="GET" className="flex items-center gap-2">
      <input
        type="text"
        name="handle"
        placeholder="@your.handle"
        required
        className="border-border w-40 rounded border bg-transparent px-2 py-1 text-xs"
      />
      <button
        type="submit"
        className="border-border rounded border px-2 py-1 text-xs hover:bg-muted"
      >
        Sign in
      </button>
    </form>
  )
}
