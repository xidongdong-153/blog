import type { PresenceReport, PresenceState, PresenceUpload } from '@/lib/presence'
import type { AppDatabase } from '@/server/infra/db/client'
import { parsePresenceState, PRESENCE_TTL_MS } from '@/lib/presence'
import { db as defaultDb } from '@/server/infra/db/client'
import { invalidateStoredPresence } from './presence.live'
import {
  deleteLatestPresenceRecord,
  findLatestPresenceRecord,
  upsertPresenceSnapshotIfNewer,
} from './presence.repository'

export interface RawPresenceRecord {
  generation: number
  seq: number
  report: PresenceReport
  receivedAt: string
  expiresAt: string
}

export async function readPresenceSnapshot(customDb: AppDatabase = defaultDb): Promise<PresenceState | null> {
  const row = await findLatestPresenceRecord(customDb)
  if (!row) return null
  return parsePresenceState({ ...row.report, receivedAt: row.receivedAt, expiresAt: row.expiresAt })
}

export async function readRawPresenceRecord(customDb: AppDatabase = defaultDb): Promise<RawPresenceRecord | null> {
  const row = await findLatestPresenceRecord(customDb)
  if (!row) return null
  return {
    generation: row.generation,
    seq: row.seq,
    report: row.report,
    receivedAt: row.receivedAt,
    expiresAt: row.expiresAt,
  }
}

export async function clearPresenceSnapshot(customDb: AppDatabase = defaultDb): Promise<boolean> {
  const deleted = await deleteLatestPresenceRecord(customDb)
  if (deleted && customDb === defaultDb) invalidateStoredPresence()
  return deleted
}

export async function savePresenceSnapshot(
  upload: PresenceUpload,
  customDb: AppDatabase = defaultDb,
): Promise<'saved' | 'stale'> {
  const now = Date.now()
  const observed = Date.parse(upload.observedAt)
  if (observed <= now - PRESENCE_TTL_MS || observed > now + 5_000) return 'stale'

  const { generation, seq, report } = upload
  const snapshot = {
    generation,
    seq,
    report,
    receivedAt: new Date(now).toISOString(),
    expiresAt: new Date(Math.min(now, observed) + PRESENCE_TTL_MS).toISOString(),
  }
  const saved = await upsertPresenceSnapshotIfNewer(snapshot, customDb)
  if (!saved) return 'stale'
  if (customDb === defaultDb) invalidateStoredPresence()
  return 'saved'
}
