import type {
  AppDatabase,
  Clock,
  ViewerSession,
  VisitorBootstrapResponse,
  VisitorSnapshotMessage,
  VisitorsServiceDeps,
  VisitorStatsResponse,
} from './visitors.types'
import { randomUUID } from 'node:crypto'
import { count } from 'drizzle-orm'
import { isValidVisitorUuid, VISITOR_SESSION_TTL_MS } from '@/lib/visitor'
import { db as defaultDb } from '@/server/infra/db/client'
import { visitorRecords } from '@/server/infra/db/schema/visitors'
import { findPublishedPostId, listPublishedSlugs } from '@/server/modules/posts/posts.service'
import { VisitorsServiceError } from './visitors.types'

const defaultClock: Clock = {
  now: () => Date.now(),
}

interface VisitorsRuntime {
  sessions: Map<string, ViewerSession>
  sessionListeners: Set<() => void>
  visitorCounter: Promise<{ total: number }> | null
}

function createVisitorsRuntime(): VisitorsRuntime {
  return { sessions: new Map(), sessionListeners: new Set(), visitorCounter: null }
}

/**
 * 访客统计与在线状态业务服务。
 * 负责匿名访客持久化登记、内存会话生命周期维护及公开状态快照计算。
 */
export class VisitorsService {
  private db: AppDatabase
  private clock: Clock
  private uuidGenerator: () => string
  private readonly runtime: VisitorsRuntime
  private readonly sessions: Map<string, ViewerSession>

  constructor(deps?: VisitorsServiceDeps, runtime = createVisitorsRuntime()) {
    this.db = deps?.db ?? defaultDb
    this.clock = deps?.clock ?? defaultClock
    this.uuidGenerator = deps?.uuidGenerator ?? randomUUID
    this.runtime = runtime
    this.sessions = runtime.sessions
  }

  onSessionsChanged(listener: () => void): () => void {
    this.runtime.sessionListeners.add(listener)
    return () => {
      this.runtime.sessionListeners.delete(listener)
    }
  }

  private notifySessionsChanged(): void {
    for (const listener of this.runtime.sessionListeners) listener()
  }

  private loadVisitorCounter(): Promise<{ total: number }> {
    if (this.runtime.visitorCounter) return this.runtime.visitorCounter

    const counter = this.db
      .select({ total: count() })
      .from(visitorRecords)
      .then(([row]) => ({ total: row?.total ?? 0 }))
      .catch((err: unknown) => {
        if (this.runtime.visitorCounter === counter) this.runtime.visitorCounter = null
        throw err
      })
    this.runtime.visitorCounter = counter
    return counter
  }

  /**
   * 匿名访客首次访问或续期登记。
   * 仅持久化存储随机 visitorId 与首次访问时间戳，不保存 IP 或任何隐私信息。
   */
  async bootstrapVisitor(cookieVisitorId?: string | null): Promise<{
    visitorId: string
    isNew: boolean
    response: VisitorBootstrapResponse
  }> {
    let visitorId = cookieVisitorId?.trim()
    if (visitorId?.startsWith('"') && visitorId.endsWith('"')) {
      visitorId = visitorId.slice(1, -1)
    }
    let isNew = false

    if (!isValidVisitorUuid(visitorId)) {
      visitorId = this.uuidGenerator()
      isNew = true
    }

    try {
      const counter = await this.loadVisitorCounter()
      if (isNew) {
        const [inserted] = await this.db
          .insert(visitorRecords)
          .values({
            visitorId,
            firstSeenAt: new Date(this.clock.now()),
          })
          .onConflictDoNothing()
          .returning({ visitorId: visitorRecords.visitorId })
        if (inserted) counter.total += 1
      }

      return {
        visitorId,
        isNew,
        response: {
          status: 'ready',
          uniqueVisitorCount: counter.total,
        },
      }
    } catch (err) {
      console.error('[VisitorsService] 访客登记失败:', err)
      throw new VisitorsServiceError('service_unavailable', 503, '访客服务暂不可用')
    }
  }

  /** 清理超过租约时长的过期会话 */
  cleanupExpiredSessions(): number {
    const now = this.clock.now()
    let removedCount = 0
    for (const [sessionId, session] of this.sessions.entries()) {
      if (session.lastSeenAt + VISITOR_SESSION_TTL_MS <= now) {
        this.sessions.delete(sessionId)
        removedCount++
      }
    }
    if (removedCount > 0) this.notifySessionsChanged()
    return removedCount
  }

  /**
   * 登记或更新页面会话。
   * 若同一 sessionId 存在旧连接，覆盖为新 connectionId 并刷新心跳。
   * 内存限制最大 2000 个活跃会话，超出时按最久未活跃时间淘汰。
   */
  registerSession(params: {
    sessionId: string
    connectionId: string
    visitorId: string
    articleSlug: string | null
  }): void {
    this.cleanupExpiredSessions()

    // 内存会话硬上限保护 (2000)，超出时淘汰最老的一项
    if (this.sessions.size >= 2000 && !this.sessions.has(params.sessionId)) {
      let oldestKey: string | null = null
      let oldestTime = Number.POSITIVE_INFINITY
      for (const [sId, record] of this.sessions.entries()) {
        if (record.lastSeenAt < oldestTime) {
          oldestTime = record.lastSeenAt
          oldestKey = sId
        }
      }
      if (oldestKey) {
        this.sessions.delete(oldestKey)
      }
    }

    this.sessions.set(params.sessionId, {
      ...params,
      lastSeenAt: this.clock.now(),
    })
    this.notifySessionsChanged()
  }

  /**
   * 客户端心跳续期。
   * 必须校验 connectionId，防止已被新连接替换的旧连接延迟心跳覆盖。
   */
  heartbeatSession(sessionId: string, connectionId: string): boolean {
    const session = this.sessions.get(sessionId)
    if (!session || session.connectionId !== connectionId) {
      return false
    }
    session.lastSeenAt = this.clock.now()
    return true
  }

  /**
   * 移除会话。
   * 传入 connectionId 时仅在连接实例匹配时才删除，防止重连期间新连接被旧连接 close 事件误删。
   */
  removeSession(sessionId: string, connectionId?: string): boolean {
    const session = this.sessions.get(sessionId)
    if (!session) return false
    if (connectionId && session.connectionId !== connectionId) {
      return false
    }
    this.sessions.delete(sessionId)
    this.notifySessionsChanged()
    return true
  }

  /** 按连接 ID 移除其名下的所有会话（连接异常中断或关闭时使用） */
  removeSessionsByConnectionId(connectionId: string): number {
    let count = 0
    for (const [sessionId, session] of this.sessions.entries()) {
      if (session.connectionId === connectionId) {
        this.sessions.delete(sessionId)
        count++
      }
    }
    if (count > 0) this.notifySessionsChanged()
    return count
  }

  /** 获取当前所有有效会话数量（包含未去重的 session 记录） */
  getActiveSessionCount(): number {
    this.cleanupExpiredSessions()
    return this.sessions.size
  }

  /**
   * 计算公开状态快照。
   * 在线访客数按 visitorId 去重；每篇文章的在线人数按 visitorId + articleSlug 去重。
   */
  async getPublicSnapshot(): Promise<VisitorSnapshotMessage> {
    this.cleanupExpiredSessions()

    const onlineVisitors = new Set<string>()
    const articleVisitorsMap = new Map<string, Set<string>>()

    for (const session of this.sessions.values()) {
      onlineVisitors.add(session.visitorId)
      if (session.articleSlug) {
        let set = articleVisitorsMap.get(session.articleSlug)
        if (!set) {
          set = new Set<string>()
          articleVisitorsMap.set(session.articleSlug, set)
        }
        set.add(session.visitorId)
      }
    }

    const articleViewerCounts: Record<string, number> = {}
    for (const [slug, set] of articleVisitorsMap.entries()) {
      if (set.size > 0) {
        articleViewerCounts[slug] = set.size
      }
    }

    let uniqueVisitorCount: number | null = null
    let status: 'ready' | 'degraded' = 'ready'
    try {
      uniqueVisitorCount = (await this.loadVisitorCounter()).total
    } catch {
      status = 'degraded'
    }

    return {
      type: 'snapshot',
      status,
      uniqueVisitorCount,
      onlineVisitorCount: onlineVisitors.size,
      articleViewerCounts,
    }
  }

  async hasPublishedArticle(slug: string): Promise<boolean> {
    return (await findPublishedPostId(slug, this.db)) !== undefined
  }

  async clearUnpublishedArticles(): Promise<void> {
    this.cleanupExpiredSessions()

    const sessionsToCheck: ViewerSession[] = []
    const slugsToCheck = new Set<string>()
    for (const session of this.sessions.values()) {
      if (session.articleSlug) {
        sessionsToCheck.push(session)
        slugsToCheck.add(session.articleSlug)
      }
    }
    if (slugsToCheck.size === 0) return

    const publishedSlugs = new Set(await listPublishedSlugs([...slugsToCheck], this.db))
    let changed = false
    for (const session of sessionsToCheck) {
      // 查询期间可能有连接移除或重新登记会话。
      if (this.sessions.get(session.sessionId) !== session) continue
      if (session.articleSlug && !publishedSlugs.has(session.articleSlug)) {
        session.articleSlug = null
        changed = true
      }
    }
    if (changed) this.notifySessionsChanged()
  }

  /** 获取公开只读统计 */
  async getStats(targetSlug?: string): Promise<VisitorStatsResponse> {
    const snapshot = await this.getPublicSnapshot()
    if (targetSlug) {
      return {
        status: snapshot.status,
        uniqueVisitorCount: snapshot.uniqueVisitorCount,
        onlineVisitorCount: snapshot.onlineVisitorCount,
        articleViewerCounts: {
          [targetSlug]: snapshot.articleViewerCounts[targetSlug] ?? 0,
        },
      }
    }
    return {
      status: snapshot.status,
      uniqueVisitorCount: snapshot.uniqueVisitorCount,
      onlineVisitorCount: snapshot.onlineVisitorCount,
      articleViewerCounts: snapshot.articleViewerCounts,
    }
  }

  /** 测试辅助：清空所有内存会话与缓存计数 */
  reset(): void {
    this.sessions.clear()
    this.runtime.visitorCounter = null
  }
}

// 自定义服务器的 WebSocket 与 Next 路由分开打包，仍在同一进程内共享访客状态。
const scope = globalThis as typeof globalThis & { blogVisitorsRuntime?: VisitorsRuntime }
const runtime = (scope.blogVisitorsRuntime ??= createVisitorsRuntime())
export const visitorsService = new VisitorsService(undefined, runtime)
