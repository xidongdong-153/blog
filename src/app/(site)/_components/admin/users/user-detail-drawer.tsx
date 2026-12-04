/* eslint-disable next/no-img-element */
'use client'

import type {
  AdminUserDetail,
  AdminUserSessionItem,
  DeleteUserResult,
  RevokeAllSessionsResult,
  RevokeSessionResult,
} from '@/server/modules/users/users.types'
import { KeyRound, LoaderCircle, LogOut, Monitor, ShieldAlert, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { formatDate, formatRelativeTime } from '@/lib/date'
import { cn } from '@/lib/utils'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'
import { Button } from '../ui/button'
import { AdminCallout } from '../ui/callout'
import { SideDrawer } from '../ui/side-drawer'
import { StatusPill } from '../ui/status-pill'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { formatProviderLabel, userAdminRequest } from './users-api'

interface UserDetailDrawerProps {
  open: boolean
  userId: string | null
  refreshKey: number
  onOpenChange: (open: boolean) => void
  onChanged: () => void
  onDeleted: () => void
}

type ConfirmAction =
  { kind: 'revoke-one'; session: AdminUserSessionItem } | { kind: 'revoke-all' } | { kind: 'delete-user' }

export function UserDetailDrawer({
  open,
  userId,
  refreshKey,
  onOpenChange,
  onChanged,
  onDeleted,
}: UserDetailDrawerProps) {
  const [detail, setDetail] = useState<AdminUserDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null)
  const confirmTriggerRef = useRef<HTMLButtonElement | null>(null)

  // 内层确认弹窗打开时隔离 Escape / Tab，避免底层抽屉提前关闭或抢焦点。
  useEffect(() => {
    if (!open || confirmAction === null) return

    function handleDocumentKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' || event.key === 'Tab') {
        event.stopPropagation()
      }
    }

    document.addEventListener('keydown', handleDocumentKeyDown)
    return () => document.removeEventListener('keydown', handleDocumentKeyDown)
  }, [open, confirmAction])

  useEffect(() => {
    if (!open || !userId) return
    const controller = new AbortController()
    setLoading(true)
    setError('')

    userAdminRequest<AdminUserDetail>(`/${encodeURIComponent(userId)}`, 'GET', undefined, controller.signal)
      .then((data) => {
        setDetail(data)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setError(err instanceof Error ? err.message : '加载用户详情失败')
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [open, userId, refreshKey])

  async function reloadDetail(targetId: string) {
    try {
      const next = await userAdminRequest<AdminUserDetail>(`/${encodeURIComponent(targetId)}`)
      setDetail(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : '刷新用户详情失败')
    }
  }

  async function handleConfirm() {
    if (!confirmAction || !detail) return
    const targetUser = detail.user

    if (confirmAction.kind === 'revoke-one') {
      const sessionId = confirmAction.session.id
      setBusyKey(`session:${sessionId}`)
      try {
        await userAdminRequest<RevokeSessionResult>(
          `/${encodeURIComponent(targetUser.id)}/sessions/${encodeURIComponent(sessionId)}`,
          'DELETE',
        )
        toast.success('已吊销该会话')
        setConfirmAction(null)
        await reloadDetail(targetUser.id)
        onChanged()
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '吊销会话失败')
      } finally {
        setBusyKey(null)
      }
      return
    }

    if (confirmAction.kind === 'revoke-all') {
      setBusyKey('revoke-all')
      try {
        const result = await userAdminRequest<RevokeAllSessionsResult>(
          `/${encodeURIComponent(targetUser.id)}/sessions`,
          'DELETE',
        )
        if (result.preservedCurrentSession) {
          toast.success(
            result.revokedCount > 0
              ? `已吊销 ${result.revokedCount} 条其他会话，当前站长会话已保留`
              : '没有其他可吊销会话，当前站长会话已保留',
          )
        } else {
          toast.success(`已吊销全部 ${result.revokedCount} 条会话`)
        }
        setConfirmAction(null)
        await reloadDetail(targetUser.id)
        onChanged()
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '批量吊销会话失败')
      } finally {
        setBusyKey(null)
      }
      return
    }

    if (confirmAction.kind === 'delete-user') {
      setBusyKey('delete-user')
      try {
        const result = await userAdminRequest<DeleteUserResult>(`/${encodeURIComponent(targetUser.id)}`, 'DELETE')
        toast.success(
          `已删除用户 ${targetUser.name}（清理 ${result.deletedSessions} 条会话、${result.deletedAccounts} 个登录绑定、${result.deletedComments} 条评论）`,
        )
        setConfirmAction(null)
        setDetail(null)
        onDeleted()
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '删除用户失败')
      } finally {
        setBusyKey(null)
      }
    }
  }

  const targetUser = detail?.user ?? null
  const isProtectedAdmin = Boolean(targetUser && (targetUser.isAdmin || targetUser.isCurrentUser))
  const revocableSessionCount = detail ? detail.sessions.filter((item) => !item.isCurrent).length : 0

  return (
    <>
      <SideDrawer
        open={open}
        onOpenChange={(next) => {
          if (!next && (busyKey !== null || confirmAction !== null)) return
          onOpenChange(next)
        }}
        title={targetUser ? targetUser.name : '用户详情'}
        description={targetUser ? targetUser.email : '查看登录渠道绑定与会话记录'}
        width="lg"
        footer={
          targetUser ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              {isProtectedAdmin ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <ShieldAlert className="size-3.5 text-primary" aria-hidden="true" />
                  站长账号与当前登录账号受保护，不可删除
                </span>
              ) : (
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={busyKey !== null}
                  onClick={(event) => {
                    confirmTriggerRef.current = event.currentTarget
                    setConfirmAction({ kind: 'delete-user' })
                  }}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  删除用户
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                关闭
              </Button>
            </div>
          ) : undefined
        }
      >
        {loading && !detail ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
            正在加载用户详情…
          </div>
        ) : error && !detail ? (
          <AdminCallout tone="error" title="无法读取用户详情">
            {error}
          </AdminCallout>
        ) : detail && targetUser ? (
          <div className="space-y-6">
            {error && (
              <AdminCallout tone="error" title="刷新失败">
                {error}
              </AdminCallout>
            )}

            <section className="rounded-lg border border-hair bg-muted/25 p-4">
              <div className="flex items-start gap-3.5">
                <div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-hair bg-muted text-sm font-semibold text-foreground">
                  {targetUser.image ? (
                    <img src={targetUser.image} alt={targetUser.name} className="size-full object-cover" />
                  ) : (
                    <span>{(targetUser.name || targetUser.email || '?').charAt(0).toUpperCase()}</span>
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-semibold text-foreground">{targetUser.name}</span>
                    {targetUser.isAdmin ? (
                      <StatusPill tone="primary">站长</StatusPill>
                    ) : (
                      <StatusPill tone="muted">普通用户</StatusPill>
                    )}
                    {targetUser.isCurrentUser && <StatusPill tone="ok">当前账号</StatusPill>}
                    <StatusPill tone={targetUser.emailVerified ? 'ok' : 'warn'}>
                      {targetUser.emailVerified ? '邮箱已验证' : '邮箱未验证'}
                    </StatusPill>
                  </div>
                  <p className="truncate font-mono text-xs text-muted-foreground">{targetUser.email}</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-xs text-muted-foreground tabular-nums">
                    <span>注册于 {formatDate(targetUser.createdAt)}</span>
                    <span>评论 {targetUser.commentCount} 条</span>
                    <span>
                      活跃会话 {targetUser.activeSessionCount} / 共 {targetUser.totalSessionCount} 条
                    </span>
                  </div>
                </div>
              </div>
            </section>

            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <KeyRound className="size-4 text-muted-foreground" aria-hidden="true" />
                  已绑定登录渠道
                  <span className="text-xs font-normal text-muted-foreground tabular-nums">
                    ({detail.accounts.length})
                  </span>
                </h3>
              </div>

              {detail.accounts.length === 0 ? (
                <div className="rounded-lg border border-dashed border-hair px-4 py-5 text-center text-xs text-muted-foreground">
                  暂无关联的第三方登录渠道
                </div>
              ) : (
                <ul className="space-y-2">
                  {detail.accounts.map((acc) => (
                    <li
                      key={acc.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-hair bg-background/60 px-3.5 py-2.5"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusPill tone="primary">{formatProviderLabel(acc.providerId)}</StatusPill>
                          <span className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
                            账号 ID: {acc.accountId}
                          </span>
                        </div>
                        {acc.scope && (
                          <p className="text-[11px] text-muted-foreground [overflow-wrap:anywhere]">
                            授权范围: {acc.scope}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                        绑定于 {formatDate(acc.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Monitor className="size-4 text-muted-foreground" aria-hidden="true" />
                  会话记录
                  <span className="text-xs font-normal text-muted-foreground tabular-nums">
                    ({detail.sessions.length})
                  </span>
                </h3>
                {detail.sessions.length > 0 && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span
                        tabIndex={busyKey !== null || revocableSessionCount === 0 ? 0 : undefined}
                        className="inline-flex rounded-md focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyKey !== null || revocableSessionCount === 0}
                          pending={busyKey === 'revoke-all'}
                          onClick={(event) => {
                            confirmTriggerRef.current = event.currentTarget
                            setConfirmAction({ kind: 'revoke-all' })
                          }}
                        >
                          <LogOut className="size-3.5" aria-hidden="true" />
                          {isProtectedAdmin ? '吊销全部其他会话' : '吊销全部会话'}
                        </Button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>
                      {revocableSessionCount === 0
                        ? '暂无可吊销的其他会话（当前会话不可吊销）'
                        : '保留当前会话并结束其他登录会话'}
                    </TooltipContent>
                  </Tooltip>
                )}
              </div>

              {detail.sessions.length === 0 ? (
                <div className="rounded-lg border border-dashed border-hair px-4 py-6 text-center text-xs text-muted-foreground">
                  当前没有任何会话记录
                </div>
              ) : (
                <ul className="space-y-2">
                  {detail.sessions.map((sess) => {
                    const isRevoking = busyKey === `session:${sess.id}`
                    return (
                      <li
                        key={sess.id}
                        className={cn(
                          'rounded-lg border p-3.5',
                          sess.isCurrent ? 'border-primary/40 bg-primary/[0.04]' : 'border-hair bg-background/60',
                        )}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-semibold text-foreground">{sess.agentSummary}</span>
                              {sess.isCurrent && <StatusPill tone="primary">当前会话</StatusPill>}
                              <StatusPill tone={sess.isActive ? 'ok' : 'muted'} dot>
                                {sess.isActive ? '活跃' : '已过期'}
                              </StatusPill>
                            </div>
                            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                              <span>IP: {sess.ipAddress || '未知'}</span>
                              <span>创建于 {formatRelativeTime(sess.createdAt)}</span>
                              <span>过期于 {formatDate(sess.expiresAt)}</span>
                            </div>
                            {sess.userAgent && (
                              <p className="font-mono text-[11px] text-muted-foreground/80 [overflow-wrap:anywhere]">
                                {sess.userAgent}
                              </p>
                            )}
                          </div>

                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span
                                tabIndex={sess.isCurrent || busyKey !== null ? 0 : undefined}
                                className="inline-flex shrink-0 rounded-md focus-visible:outline-2 focus-visible:outline-ring"
                              >
                                <Button
                                  variant="outline"
                                  size="sm"
                                  disabled={sess.isCurrent || busyKey !== null}
                                  pending={isRevoking}
                                  onClick={(event) => {
                                    confirmTriggerRef.current = event.currentTarget
                                    setConfirmAction({ kind: 'revoke-one', session: sess })
                                  }}
                                >
                                  {sess.isCurrent ? '使用中' : '吊销'}
                                </Button>
                              </span>
                            </TooltipTrigger>
                            <TooltipContent>
                              {sess.isCurrent ? '当前正在使用的站长会话不可吊销' : '吊销此会话'}
                            </TooltipContent>
                          </Tooltip>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </div>
        ) : null}
      </SideDrawer>

      <AlertDialog
        triggerRef={confirmTriggerRef}
        open={confirmAction !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && busyKey === null) setConfirmAction(null)
        }}
      >
        <AlertDialogContent
          className="z-[100]"
          overlayClassName="z-[100]"
          onClick={(event) => event.stopPropagation()}
          onEscapeKeyDown={(event) => {
            if (busyKey !== null) event.preventDefault()
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmAction?.kind === 'revoke-one'
                ? '确认吊销此会话'
                : confirmAction?.kind === 'revoke-all'
                  ? isProtectedAdmin
                    ? '确认吊销全部其他会话'
                    : '确认吊销该用户全部会话'
                  : '确认永久删除用户'}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                {confirmAction?.kind === 'revoke-one' && targetUser && (
                  <p>
                    将立即终止用户 <strong className="text-foreground">{targetUser.name}</strong> 的会话（
                    {confirmAction.session.agentSummary} / IP {confirmAction.session.ipAddress || '未知'}
                    ），对应设备需重新登录。
                  </p>
                )}
                {confirmAction?.kind === 'revoke-all' && targetUser && (
                  <p>
                    {isProtectedAdmin
                      ? `将吊销站长账号「${targetUser.name}」的 ${revocableSessionCount} 条其他会话，当前正在使用的会话会保持登录状态。`
                      : `将立即吊销用户「${targetUser.name}」的全部 ${detail?.sessions.length ?? 0} 条会话，该用户所有设备均需重新登录。`}
                  </p>
                )}
                {confirmAction?.kind === 'delete-user' && targetUser && detail && (
                  <>
                    <p>
                      即将永久删除用户 <strong className="text-foreground">{targetUser.name}</strong>（
                      {targetUser.email}），此操作不可恢复。以下关联数据将被一并级联删除：
                    </p>
                    <ul className="list-disc space-y-1 pl-5 text-xs text-foreground">
                      <li>
                        会话记录：共 {targetUser.totalSessionCount} 条（其中活跃会话 {targetUser.activeSessionCount}{' '}
                        条）
                      </li>
                      <li>OAuth 登录渠道绑定：{detail.accounts.length} 个</li>
                      <li>发表的站点评论：{targetUser.commentCount} 条（含软删记录，将从数据库永久移除）</li>
                    </ul>
                  </>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyKey !== null}>取消</AlertDialogCancel>
            <AlertDialogAction
              variant={confirmAction?.kind === 'delete-user' ? 'destructive' : 'default'}
              disabled={busyKey !== null}
              onClick={(event) => {
                event.preventDefault()
                void handleConfirm()
              }}
            >
              {busyKey !== null
                ? confirmAction?.kind === 'delete-user'
                  ? '正在删除…'
                  : '正在吊销…'
                : confirmAction?.kind === 'delete-user'
                  ? '确认永久删除'
                  : '确认吊销'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
