'use client'

import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { PaperSurface } from '../../site/paper-surface'
import { Button } from '../ui/button'

export function McpResourceCard({ address }: { address: string }) {
  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address)
      toast.success('已复制 MCP 服务地址')
    } catch {
      toast.error('无法复制。你可以选中服务地址手动复制。')
    }
  }

  return (
    <section
      aria-labelledby="mcp-service-address"
      className="relative isolate grid gap-3 rounded-xl p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-5"
    >
      <PaperSurface />
      <div className="min-w-0">
        <h2 id="mcp-service-address" className="text-sm font-medium text-foreground">
          服务地址
        </h2>
        <code dir="ltr" className="mt-1.5 block select-all text-sm text-foreground [overflow-wrap:anywhere]">
          {address}
        </code>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">把地址填入 MCP 客户端，按提示登录并授权。</p>
      </div>
      <Button variant="outline" onClick={copyAddress} className="w-fit">
        <Copy aria-hidden="true" />
        复制地址
      </Button>
    </section>
  )
}
