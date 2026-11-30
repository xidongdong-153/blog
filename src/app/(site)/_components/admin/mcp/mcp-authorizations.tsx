'use client'

import type { McpAuthorization } from '@/lib/mcp-auth'
import { useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { revokeMcpAuthorizationAction } from '@/app/(site)/admin/mcp/actions'
import { formatDate } from '@/lib/date'
import { MCP_SCOPE_DETAILS } from '../../mcp/mcp-scope-details'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'
import { Button } from '../ui/button'

export function McpAuthorizations({ authorizations }: { authorizations: McpAuthorization[] }) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [target, setTarget] = useState<McpAuthorization | null>(null)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState(false)
  const [pending, startTransition] = useTransition()

  function revoke() {
    if (!target || pending) return
    setError(false)
    startTransition(async () => {
      const revoked = await revokeMcpAuthorizationAction(target.clientId).catch(() => false)
      if (!revoked) {
        setError(true)
        return
      }
      setOpen(false)
      toast.success('已撤销授权')
    })
  }

  return (
    <section aria-labelledby="mcp-authorized-clients" className="space-y-3">
      <h2 id="mcp-authorized-clients" ref={headingRef} tabIndex={-1} className="font-serif text-2xl text-foreground">
        已授权客户端
      </h2>
      {authorizations.length ? (
        <ul className="divide-y divide-border/80 rounded-xl border border-hair bg-card/80">
          {authorizations.map((authorization) => (
            <li
              key={authorization.clientId}
              className="grid gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:p-5"
            >
              <div className="min-w-0 space-y-2">
                <h3 className="font-medium text-foreground [overflow-wrap:anywhere]">
                  <bdi>{authorization.clientName}</bdi>
                </h3>
                <p className="text-sm text-muted-foreground">
                  {authorization.scopes.map((scope) => MCP_SCOPE_DETAILS[scope].label).join('、')}
                </p>
                {authorization.redirectUris.length > 0 && (
                  <dl className="space-y-1 text-xs text-muted-foreground">
                    <dt>回调地址</dt>
                    {authorization.redirectUris.map((uri) => (
                      <dd key={uri} className="font-mono leading-relaxed [overflow-wrap:anywhere]">
                        <bdi dir="ltr">{uri}</bdi>
                      </dd>
                    ))}
                  </dl>
                )}
                <p className="text-xs text-muted-foreground">
                  授权于{' '}
                  <time dateTime={authorization.createdAt} className="font-mono">
                    {formatDate(authorization.createdAt)}
                  </time>
                </p>
              </div>
              <Button
                variant="outline"
                className="w-fit"
                aria-label={`撤销 ${authorization.clientName} 的授权`}
                onClick={(event) => {
                  triggerRef.current = event.currentTarget
                  setTarget(authorization)
                  setError(false)
                  setOpen(true)
                }}
              >
                撤销授权
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t border-hair py-6 text-sm text-muted-foreground">暂无已授权的客户端。</p>
      )}

      <AlertDialog
        triggerRef={triggerRef}
        open={open}
        onOpenChange={(next) => {
          if (!pending) setOpen(next)
        }}
      >
        <AlertDialogContent
          onEscapeKeyDown={(event) => {
            if (pending) event.preventDefault()
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            const focusTarget = triggerRef.current?.isConnected ? triggerRef.current : headingRef.current
            focusTarget?.focus({ preventScroll: true })
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>撤销 MCP 授权</AlertDialogTitle>
            <AlertDialogDescription className="[overflow-wrap:anywhere]">
              <bdi>{target?.clientName}</bdi> 的访问令牌和刷新令牌会立即失效。再次连接时需要重新授权。
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              无法撤销授权，请刷新页面后重试。
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>取消</AlertDialogCancel>
            <Button variant="destructive" pending={pending} onClick={revoke}>
              撤销授权
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
