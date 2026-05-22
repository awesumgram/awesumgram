import { Context, Effect, Layer } from "effect"
import type { Cid } from "@atproto/lex-data"
import {
  ReadableBlockstore,
  type BlockMap,
  type CommitData,
  type RepoStorage as AtprotoRepoStorage,
} from "@atproto/repo"
import type {
  BlockReadFailed,
  BlockWriteFailed,
  CommitApplyFailed,
  RootReadFailed,
  RootWriteFailed,
} from "../domain/error.js"
import { make as sqliteMake } from "./sqlite-impl.js"

export interface RepoStorageImpl {
  readonly getRoot: () => Effect.Effect<Cid | null, RootReadFailed>
  /**
   * Returns the current commit root cid AND its rev string, or null if the
   * repo has no commits yet. Powers `com.atproto.sync.getLatestCommit`
   * without forcing a full Commit load.
   */
  readonly getLatestCommit: () => Effect.Effect<
    { readonly cid: Cid; readonly rev: string } | null,
    RootReadFailed
  >
  readonly putBlock: (
    cid: Cid,
    bytes: Uint8Array,
    rev: string,
  ) => Effect.Effect<void, BlockWriteFailed>
  readonly putMany: (blocks: BlockMap, rev: string) => Effect.Effect<void, BlockWriteFailed>
  readonly updateRoot: (cid: Cid, rev: string) => Effect.Effect<void, RootWriteFailed>
  readonly applyCommit: (commit: CommitData) => Effect.Effect<void, CommitApplyFailed>
  readonly getBytes: (cid: Cid) => Effect.Effect<Uint8Array | null, BlockReadFailed>
  readonly has: (cid: Cid) => Effect.Effect<boolean, BlockReadFailed>
  readonly getBlocks: (
    cids: ReadonlyArray<Cid>,
  ) => Effect.Effect<
    { readonly blocks: BlockMap; readonly missing: ReadonlyArray<Cid> },
    BlockReadFailed
  >
}

export class RepoStorage extends Context.Tag("@awesumgram/atproto-pds/RepoStorage")<
  RepoStorage,
  RepoStorageImpl
>() {
  static readonly Live = Layer.effect(this, sqliteMake)
}

/**
 * Bridge our Effect-shaped storage to @atproto/repo's class-based RepoStorage.
 * Extends ReadableBlockstore so it inherits the concrete readObj / readRecord
 * helpers atop our abstract getBytes/has/getBlocks. Uses Effect.runPromise at
 * the boundary; fiber context (Tracer, etc.) is not propagated.
 */
export class EffectBlockstore extends ReadableBlockstore implements AtprotoRepoStorage {
  constructor(private readonly impl: RepoStorageImpl) {
    super()
  }
  getRoot(): Promise<Cid | null> {
    return Effect.runPromise(this.impl.getRoot())
  }
  async putBlock(cid: Cid, bytes: Uint8Array, rev: string): Promise<void> {
    await Effect.runPromise(this.impl.putBlock(cid, bytes, rev))
  }
  async putMany(blocks: BlockMap, rev: string): Promise<void> {
    await Effect.runPromise(this.impl.putMany(blocks, rev))
  }
  async updateRoot(cid: Cid, rev: string): Promise<void> {
    await Effect.runPromise(this.impl.updateRoot(cid, rev))
  }
  async applyCommit(commit: CommitData): Promise<void> {
    await Effect.runPromise(this.impl.applyCommit(commit))
  }
  getBytes(cid: Cid): Promise<Uint8Array | null> {
    return Effect.runPromise(this.impl.getBytes(cid))
  }
  has(cid: Cid): Promise<boolean> {
    return Effect.runPromise(this.impl.has(cid))
  }
  async getBlocks(cids: Cid[]): Promise<{ blocks: BlockMap; missing: Cid[] }> {
    const { blocks, missing } = await Effect.runPromise(this.impl.getBlocks(cids))
    return { blocks, missing: [...missing] }
  }
}
