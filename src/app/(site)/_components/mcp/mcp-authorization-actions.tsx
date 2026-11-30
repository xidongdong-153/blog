'use client'

import type { McpLoginProviders } from '@/lib/mcp-auth'
import { useState } from 'react'
import { decideMcpConsentAction } from '@/app/(site)/oauth/mcp/actions'
import { signIn } from '@/lib/auth-client'
import { Button } from '../admin/ui/button'
import { GithubIcon, GoogleIcon } from '../comment/comment-icons'

const LOGIN_PATH = '/oauth/mcp/login'

type Choice = 'github' | 'google' | 'accept' | 'deny'

export function McpAuthorizationActions({
  oauthQuery,
  providers,
}: {
  oauthQuery: string
  providers?: McpLoginProviders
}) {
  const [pending, setPending] = useState<Choice | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [callbackUrl, setCallbackUrl] = useState<string | null>(null)

  async function handleChoice(choice: Choice) {
    if (pending) return
    setPending(choice)
    setError(null)

    if (choice === 'github' || choice === 'google') {
      try {
        const { data } = await signIn.social(
          { provider: choice, callbackURL: LOGIN_PATH, errorCallbackURL: LOGIN_PATH },
          { body: { oauth_query: oauthQuery } },
        )
        if (data?.redirect && data.url) return
      } catch {
        // 登录未开始，保留原授权请求供重试。
      }
      setError('无法打开登录页面，请重试。')
      setPending(null)
      return
    }

    const url = await decideMcpConsentAction(oauthQuery, choice === 'accept').catch(() => null)
    if (url) {
      setCallbackUrl(url)
      window.location.assign(url)
      return
    }
    setError('无法提交授权决定。请回到 MCP 客户端重新连接。')
    setPending(null)
  }

  if (callbackUrl) {
    return (
      <Button asChild variant="outline">
        <a href={callbackUrl} rel="noreferrer">
          返回 MCP 客户端
        </a>
      </Button>
    )
  }

  return (
    <div className="space-y-3">
      {providers ? (
        providers.github || providers.google ? (
          <div className="grid gap-2 sm:grid-flow-col sm:auto-cols-fr">
            {providers.github && (
              <Button
                variant="outline"
                disabled={pending !== null}
                pending={pending === 'github'}
                onClick={() => handleChoice('github')}
              >
                <GithubIcon />
                使用 GitHub 登录
              </Button>
            )}
            {providers.google && (
              <Button
                variant="outline"
                disabled={pending !== null}
                pending={pending === 'google'}
                onClick={() => handleChoice('google')}
              >
                <GoogleIcon />
                使用 Google 登录
              </Button>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">博客尚未启用 GitHub 或 Google 登录。</p>
        )
      ) : null}
      <div className="flex flex-wrap gap-2">
        {!providers && (
          <Button disabled={pending !== null} pending={pending === 'accept'} onClick={() => handleChoice('accept')}>
            同意授权
          </Button>
        )}
        <Button
          variant={providers ? 'ghost' : 'outline'}
          disabled={pending !== null}
          pending={pending === 'deny'}
          onClick={() => handleChoice('deny')}
        >
          拒绝授权
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm leading-relaxed text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
