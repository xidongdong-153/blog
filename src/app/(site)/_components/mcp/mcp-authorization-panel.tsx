import type { McpInteraction } from '@/lib/mcp-auth'
import { PageHeader } from '../site/page-header'
import { PaperSurface } from '../site/paper-surface'
import { McpAuthorizationActions } from './mcp-authorization-actions'
import { MCP_SCOPE_DETAILS } from './mcp-scope-details'

export function McpAuthorizationPanel({
  request,
  step,
  loginFailed,
}: {
  request: McpInteraction
  step: 'login' | 'consent'
  loginFailed?: boolean
}) {
  const canAccept = step === 'consent' && request.status === 'owner'

  return (
    <div className="space-y-6 sm:space-y-8">
      <PageHeader title={step === 'consent' ? '确认 MCP 授权' : '登录以授权 MCP'} />

      {request.status === 'invalid' ? (
        <p className="text-sm leading-relaxed text-muted-foreground">
          {loginFailed ? '登录未完成。' : '授权请求无效或已过期。'}请回到 MCP 客户端重新连接。
        </p>
      ) : (
        <div className="relative isolate space-y-5 rounded-xl p-5 sm:p-6">
          <PaperSurface />
          <dl className="grid gap-4 text-sm">
            <div>
              <dt className="text-muted-foreground">客户端</dt>
              <dd className="mt-1 text-base font-medium text-foreground [overflow-wrap:anywhere]">
                <bdi>{request.clientName}</bdi>
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">回调地址</dt>
              <dd className="mt-1 font-mono text-xs leading-relaxed text-foreground [overflow-wrap:anywhere]">
                <bdi dir="ltr">{request.redirectUri}</bdi>
              </dd>
            </div>
          </dl>

          {canAccept ? (
            <div className="border-t border-hair pt-4 text-sm">
              <h2 className="font-medium text-foreground">申请权限</h2>
              <ul className="mt-3 space-y-3">
                {request.scopes.map((scope) => {
                  const { label, description } = MCP_SCOPE_DETAILS[scope]
                  return (
                    <li key={scope}>
                      <p className="font-medium text-foreground">{label}</p>
                      <p className="mt-0.5 leading-relaxed text-muted-foreground">{description}</p>
                    </li>
                  )
                })}
              </ul>
            </div>
          ) : (
            <p className="border-t border-hair pt-4 text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
              {request.status === 'forbidden' && (
                <>
                  当前账号
                  {request.email ? (
                    <>
                      （<bdi>{request.email}</bdi>）
                    </>
                  ) : null}
                  没有站长权限。
                </>
              )}
              请使用站长账号登录博客。
            </p>
          )}

          <McpAuthorizationActions
            oauthQuery={request.oauthQuery}
            providers={canAccept ? undefined : request.providers}
          />
        </div>
      )}
    </div>
  )
}
