'use client'

import { Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '../ui/button'

export function McpResourceCard({ address }: { address: string }) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(setCopied, 2000, false)
    return () => window.clearTimeout(timer)
  }, [copied])

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address)
      setCopied(true)
      toast.success('已复制 MCP 服务地址')
    } catch {
      toast.error('无法复制。你可以选中服务地址手动复制。')
    }
  }

  return (
    <section
      aria-labelledby="mcp-service-address"
      className="grid gap-4 rounded-xl border border-hair bg-card p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
    >
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="mcp-service-address" className="text-sm font-semibold text-foreground">
            MCP 服务地址
          </h2>
          <span className="text-xs text-muted-foreground">OAuth 2.1 受保护资源端点</span>
        </div>
        <code
          dir="ltr"
          className="block rounded-lg border border-hair bg-muted/40 px-3 py-2 font-mono text-xs leading-relaxed text-foreground tabular-nums select-all [overflow-wrap:anywhere]"
        >
          {address}
        </code>
        <p className="text-xs leading-relaxed text-muted-foreground">
          将此地址填入支持 MCP 的客户端（如 Claude Desktop、Cursor 等），按客户端提示完成站点登录并授予所需权限。
        </p>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => void copyAddress()} className="w-fit">
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        {copied ? '已复制' : '复制地址'}
      </Button>
    </section>
  )
}
