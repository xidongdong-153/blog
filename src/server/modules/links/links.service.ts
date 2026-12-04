import type { AnyColumn } from 'drizzle-orm'
import type {
  AdminFriendLinkCounts,
  AdminFriendLinkDto,
  AdminFriendLinkFields,
  AdminFriendLinkFilter,
  AdminFriendLinkListResult,
  AdminFriendLinkPatch,
  AdminReviewFriendLinkInput,
  AdminReviewFriendLinkResult,
  ApplyFriendLinkInput,
  FriendLinkBatchCheckInput,
  FriendLinkBatchCheckResult,
  FriendLinkCheckResult,
  FriendLinkItem,
  FriendReviewEmailStatus,
  FriendReviewRecordDto,
  ReviewFriendLinkResult,
} from './links.types'
import type { FriendLinkRecord } from '@/server/infra/db/schema'
import crypto from 'node:crypto'
import { and, asc, desc, eq, gt, inArray, or, sql } from 'drizzle-orm'
import { db } from '@/server/infra/db/client'
import { friendLinks } from '@/server/infra/db/schema'
import { sendFriendApplyEmail, sendFriendReviewResultEmail } from '@/server/infra/email'
import { recordSystemLog } from '@/server/modules/system/system-log.service'
import { checkFriendLinkHealth, checkFriendLinksBatch } from './links-health'

export class LinksServiceError extends Error {
  statusCode: 400 | 401 | 403 | 404 | 409 | 410 | 429 | 500

  constructor(statusCode: LinksServiceError['statusCode'], message: string) {
    super(message)
    this.name = 'LinksServiceError'
    this.statusCode = statusCode
  }
}

function isValidUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function isValidEmail(emailStr: string): boolean {
  return /^[^\s@]+@[^\s@][^\s.@]*\.[^\s@]+$/.test(emailStr)
}

/** 只匹配新版摘要，历史审批链接失效，待审申请仍可从后台处理。 */
function hashReviewToken(token: string): string {
  return `v2:${crypto.createHash('sha256').update(token.trim()).digest('hex')}`
}

/** 保存待审申请，并提供回包后发送通知的操作。 */
export async function applyFriendLink(input: ApplyFriendLinkInput) {
  const nickname = typeof input.nickname === 'string' ? input.nickname.trim() : ''
  const siteName = typeof input.siteName === 'string' ? input.siteName.trim() : ''
  const siteUrl = typeof input.siteUrl === 'string' ? input.siteUrl.trim() : ''
  const email = typeof input.email === 'string' ? input.email.trim() : ''
  const avatarUrl = typeof input.avatarUrl === 'string' ? input.avatarUrl.trim() : ''
  const description = typeof input.description === 'string' ? input.description.trim() : ''
  const hasAddedUs = Boolean(input.hasAddedUs)

  if (!nickname || nickname.length > 32) {
    throw new LinksServiceError(400, '请填写你的称呼（32 字以内）')
  }

  if (!siteName || siteName.length > 50) {
    throw new LinksServiceError(400, '请填写站点名称（50 字以内）')
  }

  if (!siteUrl || !isValidUrl(siteUrl) || siteUrl.length > 200) {
    throw new LinksServiceError(400, '请填写有效的站点网址（需以 http:// 或 https:// 开头）')
  }

  if (!email || !isValidEmail(email) || email.length > 100) {
    throw new LinksServiceError(400, '请填写有效的联系邮箱')
  }

  if (avatarUrl && (!isValidUrl(avatarUrl) || avatarUrl.length > 300)) {
    throw new LinksServiceError(400, '头像链接格式不正确')
  }

  if (!description || description.length > 150) {
    throw new LinksServiceError(400, '请填写站点简介（150 字以内）')
  }

  const reviewToken = crypto.randomUUID()
  const now = new Date()
  const tokenExpiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
  let applicationId: number

  try {
    const [inserted] = await db
      .insert(friendLinks)
      .values({
        name: siteName,
        url: siteUrl,
        description,
        avatarUrl: avatarUrl || null,
        ownerName: nickname,
        email,
        hasAddedUs: hasAddedUs ? 1 : 0,
        status: 'pending',
        reviewToken: hashReviewToken(reviewToken),
        tokenExpiresAt,
        sortOrder: 0,
        isBroken: 0,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: friendLinks.id })
    applicationId = inserted.id
  } catch (error) {
    const eventId = recordSystemLog({ kind: 'link-write-failed' })
    console.error('[LinksService] 友链申请写入失败', {
      eventId,
      error: error instanceof Error ? error.name : 'UnknownError',
    })
    throw new LinksServiceError(500, '系统数据写入失败，请稍后重试')
  }

  return {
    async notifyOwner() {
      const result = await sendFriendApplyEmail({
        nickname,
        siteName,
        siteUrl,
        email,
        avatarUrl: avatarUrl || undefined,
        description,
        hasAddedUs,
        reviewToken,
      })
      if (result.mocked || !result.success) {
        const eventId = recordSystemLog({
          kind: 'link-notification-failed',
          applicationId,
          mailConfigured: !result.mocked,
        })
        console.warn('[LinksService] 待审友链通知未发送', {
          eventId,
          id: applicationId,
          reason: result.mocked ? '未配置邮件发送服务' : result.error,
        })
      }
    },
  }
}

/**
 * 查询待审核友链申请详情（供确认落地页展示）。
 */
export async function getFriendReviewDetail(token: string): Promise<FriendReviewRecordDto> {
  if (!token || typeof token !== 'string') {
    throw new LinksServiceError(400, '缺失审批凭证')
  }

  const hashedToken = hashReviewToken(token)
  let record
  try {
    record = await db.query.friendLinks.findFirst({
      where: and(eq(friendLinks.reviewToken, hashedToken), eq(friendLinks.status, 'pending')),
    })
  } catch (error) {
    console.error('[LinksService] 查询待审申请失败', error instanceof Error ? error.name : 'UnknownError')
    throw new LinksServiceError(500, '查询申请信息失败')
  }

  if (!record) {
    throw new LinksServiceError(404, '该审批链接已失效或申请已被处理')
  }

  if (!record.tokenExpiresAt || record.tokenExpiresAt.getTime() <= Date.now()) {
    throw new LinksServiceError(410, '该审批链接已过期，请在后台处理')
  }

  return {
    id: record.id,
    siteName: record.name,
    siteUrl: record.url,
    description: record.description,
    avatarUrl: record.avatarUrl,
    nickname: record.ownerName,
    email: record.email,
    hasAddedUs: Boolean(record.hasAddedUs),
    status: 'pending',
    createdAt: record.createdAt,
  }
}

/** 完成邮件审批，只有成功更新状态后才发送结果通知。 */
export async function reviewFriendLink(token: string, action: string): Promise<ReviewFriendLinkResult> {
  const trimmedToken = typeof token === 'string' ? token.trim() : ''
  if (!trimmedToken) {
    throw new LinksServiceError(400, '缺少审批令牌')
  }

  if (action !== 'approve' && action !== 'reject') {
    throw new LinksServiceError(400, '未知的审批操作')
  }

  const now = new Date()
  const status = action === 'approve' ? 'approved' : 'rejected'
  let updated: FriendLinkRecord | undefined
  try {
    ;[updated] = await db
      .update(friendLinks)
      .set({ status, reviewToken: null, tokenExpiresAt: null, updatedAt: now })
      .where(
        and(
          eq(friendLinks.reviewToken, hashReviewToken(trimmedToken)),
          eq(friendLinks.status, 'pending'),
          gt(friendLinks.tokenExpiresAt, sql`cast(unixepoch('subsecond') * 1000 as integer)`),
        ),
      )
      .returning()
  } catch (error) {
    console.error('[LinksService] 审批更新失败', error instanceof Error ? error.name : 'UnknownError')
    throw new LinksServiceError(500, '执行审批失败，请重试')
  }

  if (!updated) {
    await getFriendReviewDetail(trimmedToken)
    throw new LinksServiceError(409, '申请状态已变化，请刷新后再试')
  }

  void sendFriendReviewResultEmail({
    email: updated.email,
    nickname: updated.ownerName,
    siteName: updated.name,
    siteUrl: updated.url,
    status,
  }).catch((error) => {
    console.error('[LinksService] 审核结果邮件发送异常', error instanceof Error ? error.name : 'UnknownError')
  })

  return {
    success: true,
    message:
      action === 'approve'
        ? `已成功通过「${updated.name}」的友链申请，该站点已在前台展示`
        : `已将「${updated.name}」的友链申请标记为婉拒`,
    action,
  }
}

/**
 * 查询已通过审核且未掉链的公开友链列表，按排序权重倒序、加入时间正序返回，供前台页面展示。
 */
export async function getApprovedFriendLinks(): Promise<FriendLinkItem[]> {
  try {
    const records = await db.query.friendLinks.findMany({
      where: and(eq(friendLinks.status, 'approved'), eq(friendLinks.isBroken, 0)),
      orderBy: [desc(friendLinks.sortOrder), asc(friendLinks.createdAt), asc(friendLinks.id)],
    })

    return records.map((r) => ({
      id: r.id,
      name: r.name,
      ownerName: r.ownerName || undefined,
      description: r.description,
      url: r.url,
      avatarUrl: r.avatarUrl || undefined,
      createdAt: r.createdAt.toISOString(),
    }))
  } catch (err) {
    console.error('[LinksService] 查询公开友链失败:', err)
    return []
  }
}

// ───────────────────────── 后台管理 ─────────────────────────

const ADMIN_PAGE_SIZE = 20
const BATCH_CHECK_LIMIT = 50

function toAdminDto(r: FriendLinkRecord): AdminFriendLinkDto {
  return {
    id: r.id,
    name: r.name,
    url: r.url,
    description: r.description,
    avatarUrl: r.avatarUrl,
    ownerName: r.ownerName,
    email: r.email,
    hasAddedUs: Boolean(r.hasAddedUs),
    status: (['pending', 'approved', 'rejected'].includes(r.status)
      ? r.status
      : 'pending') as AdminFriendLinkDto['status'],
    sortOrder: r.sortOrder,
    isBroken: Boolean(r.isBroken),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }
}

function adminDbError(label: string, err: unknown): never {
  if (err instanceof LinksServiceError) throw err
  console.error(`[LinksService] ${label}:`, err)
  throw new LinksServiceError(500, '系统数据读写失败，请稍后重试')
}

/** 校验并规整后台提交的友链字段；patch 模式只校验出现的字段。 */
function normalizeAdminFields(input: AdminFriendLinkPatch, partial: boolean): Partial<typeof friendLinks.$inferInsert> {
  const out: Partial<typeof friendLinks.$inferInsert> = {}
  const has = (key: keyof AdminFriendLinkPatch) => !partial || input[key] !== undefined

  if (has('name')) {
    const name = (input.name ?? '').trim()
    if (!name || name.length > 50) throw new LinksServiceError(400, '请填写站点名称（50 字以内）')
    out.name = name
  }
  if (has('url')) {
    const url = (input.url ?? '').trim()
    if (!url || !isValidUrl(url) || url.length > 200) {
      throw new LinksServiceError(400, '请填写有效的站点网址（需以 http:// 或 https:// 开头）')
    }
    out.url = url
  }
  if (has('description')) {
    const description = (input.description ?? '').trim()
    if (!description || description.length > 150) throw new LinksServiceError(400, '请填写站点简介（150 字以内）')
    out.description = description
  }
  if (input.avatarUrl !== undefined) {
    const avatarUrl = (input.avatarUrl ?? '').trim()
    if (avatarUrl && (!isValidUrl(avatarUrl) || avatarUrl.length > 300)) {
      throw new LinksServiceError(400, '头像链接格式不正确')
    }
    out.avatarUrl = avatarUrl || null
  }
  if (input.ownerName !== undefined) {
    const ownerName = input.ownerName.trim()
    if (ownerName.length > 32) throw new LinksServiceError(400, '称呼不能超过 32 字')
    out.ownerName = ownerName
  }
  if (input.email !== undefined) {
    const email = input.email.trim()
    if (email && (!isValidEmail(email) || email.length > 100)) throw new LinksServiceError(400, '请填写有效的联系邮箱')
    out.email = email
  }
  if (input.hasAddedUs !== undefined) out.hasAddedUs = input.hasAddedUs ? 1 : 0
  if (input.isBroken !== undefined) out.isBroken = input.isBroken ? 1 : 0
  if (input.sortOrder !== undefined) {
    if (!Number.isInteger(input.sortOrder) || Math.abs(input.sortOrder) > 9999) {
      throw new LinksServiceError(400, '排序权重需为 -9999 到 9999 的整数')
    }
    out.sortOrder = input.sortOrder
  }
  if (input.status !== undefined) {
    if (!['pending', 'approved', 'rejected'].includes(input.status)) throw new LinksServiceError(400, '未知的友链状态')
    out.status = input.status
    // 状态由站长直接确定后，一次性审批令牌不再有效。
    out.reviewToken = null
    out.tokenExpiresAt = null
  }
  return out
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`)
}

function filterCondition(status: AdminFriendLinkFilter) {
  if (status === 'broken') return eq(friendLinks.isBroken, 1)
  if (status === 'all') return undefined
  return eq(friendLinks.status, status)
}

export async function getAdminFriendLinkCounts(): Promise<AdminFriendLinkCounts> {
  try {
    const [row] = await db
      .select({
        all: sql<number>`count(*)`,
        pending: sql<number>`coalesce(sum(case when ${friendLinks.status} = 'pending' then 1 else 0 end), 0)`,
        approved: sql<number>`coalesce(sum(case when ${friendLinks.status} = 'approved' then 1 else 0 end), 0)`,
        rejected: sql<number>`coalesce(sum(case when ${friendLinks.status} = 'rejected' then 1 else 0 end), 0)`,
        broken: sql<number>`coalesce(sum(case when ${friendLinks.isBroken} = 1 then 1 else 0 end), 0)`,
      })
      .from(friendLinks)
    return {
      all: Number(row?.all ?? 0),
      pending: Number(row?.pending ?? 0),
      approved: Number(row?.approved ?? 0),
      rejected: Number(row?.rejected ?? 0),
      broken: Number(row?.broken ?? 0),
    }
  } catch (err) {
    return adminDbError('统计友链失败', err)
  }
}

/** 后台友链列表：状态筛选 + 关键词搜索 + 分页，待审核优先。 */
export async function listAdminFriendLinks(params: {
  status?: AdminFriendLinkFilter
  q?: string
  page?: number
}): Promise<AdminFriendLinkListResult> {
  const status = params.status ?? 'all'
  const keyword = (params.q ?? '').trim().slice(0, 100)
  const requestedPage = Math.max(1, Math.floor(params.page ?? 1) || 1)

  const conditions = [filterCondition(status)]
  if (keyword) {
    const pattern = `%${escapeLike(keyword)}%`
    const match = (col: AnyColumn) => sql`${col} like ${pattern} escape '\\'`
    conditions.push(
      or(
        match(friendLinks.name),
        match(friendLinks.url),
        match(friendLinks.ownerName),
        match(friendLinks.email),
        match(friendLinks.description),
      ),
    )
  }
  const where = and(...conditions)

  try {
    const counts = await getAdminFriendLinkCounts()
    const [{ total }] = await db
      .select({ total: sql<number>`count(*)` })
      .from(friendLinks)
      .where(where)
    const totalNum = Number(total)
    const totalPages = Math.max(1, Math.ceil(totalNum / ADMIN_PAGE_SIZE))
    const page = Math.min(requestedPage, totalPages)
    const rows = await db
      .select()
      .from(friendLinks)
      .where(where)
      .orderBy(
        sql`case when ${friendLinks.status} = 'pending' then 0 else 1 end`,
        desc(friendLinks.createdAt),
        desc(friendLinks.id),
      )
      .limit(ADMIN_PAGE_SIZE)
      .offset((page - 1) * ADMIN_PAGE_SIZE)

    return { items: rows.map(toAdminDto), counts, page, pageSize: ADMIN_PAGE_SIZE, total: totalNum, totalPages }
  } catch (err) {
    return adminDbError('查询后台友链失败', err)
  }
}

/** 站长手动新增友链，默认直接通过，不发送任何邮件。 */
export async function createAdminFriendLink(input: AdminFriendLinkFields): Promise<AdminFriendLinkDto> {
  const fields = normalizeAdminFields(input, false)
  const now = new Date()
  try {
    const [created] = await db
      .insert(friendLinks)
      .values({
        name: fields.name!,
        url: fields.url!,
        description: fields.description!,
        avatarUrl: fields.avatarUrl ?? null,
        ownerName: fields.ownerName ?? '',
        email: fields.email ?? '',
        hasAddedUs: fields.hasAddedUs ?? 0,
        status: fields.status ?? 'approved',
        reviewToken: null,
        tokenExpiresAt: null,
        sortOrder: fields.sortOrder ?? 0,
        isBroken: fields.isBroken ?? 0,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
    return toAdminDto(created)
  } catch (err) {
    return adminDbError('新增友链失败', err)
  }
}

async function requireFriendLink(id: number): Promise<FriendLinkRecord> {
  let record: FriendLinkRecord | undefined
  try {
    record = await db.query.friendLinks.findFirst({ where: eq(friendLinks.id, id) })
  } catch (err) {
    return adminDbError('查询友链失败', err)
  }
  if (!record) throw new LinksServiceError(404, '友链不存在或已被删除')
  return record
}

export async function updateAdminFriendLink(id: number, patch: AdminFriendLinkPatch): Promise<AdminFriendLinkDto> {
  const current = await requireFriendLink(id)
  const fields = normalizeAdminFields(patch, true)
  if (Object.keys(fields).length === 0) throw new LinksServiceError(400, '没有需要更新的字段')
  if (current.status === 'pending' && fields.status === 'pending') {
    delete fields.reviewToken
    delete fields.tokenExpiresAt
  }

  const matchStatus = fields.status === undefined ? undefined : eq(friendLinks.status, current.status)
  try {
    const [updated] = await db
      .update(friendLinks)
      .set({ ...fields, updatedAt: new Date() })
      .where(and(eq(friendLinks.id, id), matchStatus))
      .returning()
    if (!updated) throw new LinksServiceError(409, '友链状态已变化，请刷新后再试')
    return toAdminDto(updated)
  } catch (err) {
    return adminDbError('更新友链失败', err)
  }
}

export async function deleteAdminFriendLink(id: number): Promise<void> {
  await requireFriendLink(id)
  try {
    await db.delete(friendLinks).where(eq(friendLinks.id, id))
  } catch (err) {
    adminDbError('删除友链失败', err)
  }
}

/** 站长按 ID 审核：不依赖邮件令牌，邮件失败不回滚状态。 */
export async function reviewAdminFriendLink(
  id: number,
  input: AdminReviewFriendLinkInput,
): Promise<AdminReviewFriendLinkResult> {
  const record = await requireFriendLink(id)
  const status = input.action === 'approve' ? 'approved' : 'rejected'
  if (record.status === status) {
    throw new LinksServiceError(400, `该友链已是「${status === 'approved' ? '已通过' : '已婉拒'}」状态`)
  }

  let updated: FriendLinkRecord | undefined
  try {
    ;[updated] = await db
      .update(friendLinks)
      .set({ status, reviewToken: null, tokenExpiresAt: null, updatedAt: new Date() })
      .where(and(eq(friendLinks.id, id), eq(friendLinks.status, record.status)))
      .returning()
  } catch (err) {
    return adminDbError('审核友链失败', err)
  }

  if (!updated) throw new LinksServiceError(409, '审核状态已变化，请刷新后再试')

  let emailStatus: FriendReviewEmailStatus = 'skipped'
  if ((input.notifyEmail ?? true) && updated.email.trim()) {
    try {
      const result = await sendFriendReviewResultEmail({
        email: updated.email,
        nickname: updated.ownerName || '朋友',
        siteName: updated.name,
        siteUrl: updated.url,
        status,
        reason: status === 'rejected' ? input.reason : undefined,
      })
      emailStatus = !result.success ? 'failed' : result.mocked ? 'mocked' : 'sent'
    } catch (error) {
      console.error('[LinksService] 审核结果邮件发送异常', error instanceof Error ? error.name : 'UnknownError')
      emailStatus = 'failed'
    }
  }

  return {
    id,
    status,
    message: status === 'approved' ? `已通过「${updated.name}」，前台已展示` : `已婉拒「${updated.name}」`,
    emailStatus,
  }
}

async function applyCheckResult(
  record: Pick<FriendLinkRecord, 'id' | 'isBroken'>,
  result: Awaited<ReturnType<typeof checkFriendLinkHealth>>,
  autoUpdateBroken: boolean,
): Promise<FriendLinkCheckResult> {
  let isBroken = Boolean(record.isBroken)
  const next = !result.ok
  if (autoUpdateBroken && next !== isBroken) {
    await db
      .update(friendLinks)
      .set({ isBroken: next ? 1 : 0, updatedAt: new Date() })
      .where(eq(friendLinks.id, record.id))
    isBroken = next
  }
  return {
    id: record.id,
    url: result.url,
    ok: result.ok,
    statusCode: result.statusCode,
    latencyMs: result.latencyMs,
    finalUrl: result.finalUrl,
    error: result.error,
    isBroken,
  }
}

export async function checkAdminFriendLink(id: number, autoUpdateBroken = false): Promise<FriendLinkCheckResult> {
  const record = await requireFriendLink(id)
  const result = await checkFriendLinkHealth(record.url)
  try {
    return await applyCheckResult(record, result, autoUpdateBroken)
  } catch (err) {
    return adminDbError('保存检测结果失败', err)
  }
}

export async function checkAdminFriendLinksBatch(
  input: FriendLinkBatchCheckInput,
): Promise<FriendLinkBatchCheckResult> {
  const autoUpdateBroken = input.autoUpdateBroken ?? false
  let records: FriendLinkRecord[]
  let truncated = false
  try {
    if (input.ids?.length) {
      const ids = [...new Set(input.ids)].slice(0, BATCH_CHECK_LIMIT)
      truncated = new Set(input.ids).size > BATCH_CHECK_LIMIT
      records = await db.select().from(friendLinks).where(inArray(friendLinks.id, ids))
    } else {
      const where = (input.scope ?? 'approved') === 'approved' ? eq(friendLinks.status, 'approved') : undefined
      records = await db
        .select()
        .from(friendLinks)
        .where(where)
        .orderBy(desc(friendLinks.sortOrder), asc(friendLinks.createdAt), asc(friendLinks.id))
        .limit(BATCH_CHECK_LIMIT + 1)
      if (records.length > BATCH_CHECK_LIMIT) {
        truncated = true
        records = records.slice(0, BATCH_CHECK_LIMIT)
      }
    }
  } catch (err) {
    return adminDbError('查询待检测友链失败', err)
  }

  const checked = await checkFriendLinksBatch(records)
  try {
    const results = await Promise.all(
      checked.map(({ item, result }) => applyCheckResult(item, result, autoUpdateBroken)),
    )
    const okCount = results.filter((r) => r.ok).length
    return { total: results.length, okCount, failedCount: results.length - okCount, truncated, results }
  } catch (err) {
    return adminDbError('保存检测结果失败', err)
  }
}
