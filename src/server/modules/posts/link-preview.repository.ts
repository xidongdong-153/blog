import type { DbExecutor } from '@/server/infra/db/client'
import type { LinkPreviewRecord, NewLinkPreviewRecord } from '@/server/infra/db/schema/link-previews'
import { eq, inArray, lt } from 'drizzle-orm'
import { db as defaultDb } from '@/server/infra/db/client'
import { linkPreviews } from '@/server/infra/db/schema/link-previews'

export interface RefreshLinkPreviewRetryInput {
  url: string
  fetchedAt: string
  expiresAt: string
  errorCode: string | null
}

export function listLinkPreviewsByUrls(urls: string[], db: DbExecutor = defaultDb): Promise<LinkPreviewRecord[]> {
  if (urls.length === 0) return Promise.resolve([])
  return db.select().from(linkPreviews).where(inArray(linkPreviews.url, urls))
}

export async function findLinkPreviewByUrl(
  url: string,
  db: DbExecutor = defaultDb,
): Promise<LinkPreviewRecord | undefined> {
  const [existing] = await db.select().from(linkPreviews).where(eq(linkPreviews.url, url)).limit(1)
  return existing
}

export function listExpiredLinkPreviews(beforeIso: string, db: DbExecutor = defaultDb): Promise<LinkPreviewRecord[]> {
  return db.select().from(linkPreviews).where(lt(linkPreviews.expiresAt, beforeIso))
}

export async function refreshLinkPreviewRetryWindow(
  input: RefreshLinkPreviewRetryInput,
  db: DbExecutor = defaultDb,
): Promise<void> {
  await db
    .update(linkPreviews)
    .set({
      fetchedAt: input.fetchedAt,
      expiresAt: input.expiresAt,
      errorCode: input.errorCode,
    })
    .where(eq(linkPreviews.url, input.url))
}

export async function upsertLinkPreviewRecord(record: NewLinkPreviewRecord, db: DbExecutor = defaultDb): Promise<void> {
  await db
    .insert(linkPreviews)
    .values(record)
    .onConflictDoUpdate({
      target: linkPreviews.url,
      set: {
        platform: record.platform,
        status: record.status,
        title: record.title,
        description: record.description,
        fetchedAt: record.fetchedAt,
        expiresAt: record.expiresAt,
        errorCode: record.errorCode,
      },
    })
}
