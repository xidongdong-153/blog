import type { ReactNode } from 'react'
import { AdminUiProvider } from '@/app/(site)/_components/admin/admin-ui-provider'

/** 独立后台路由组根布局：脱离公开页头、页脚与氛围画布，提供纯净工作台底布。 */
export default function AdminRootGroupLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <AdminUiProvider>{children}</AdminUiProvider>
    </div>
  )
}
