import type { Metadata } from 'next'
import { ProjectsManager } from '@/app/(site)/_components/admin/projects/projects-manager'
import { requireSiteAdmin } from '@/server/modules/auth/admin-page'
import { listAdminProjects } from '@/server/modules/projects/projects.service'

export const metadata: Metadata = { title: '项目' }
export const dynamic = 'force-dynamic'

export default async function AdminProjectsPage({ searchParams }: { searchParams: Promise<{ action?: string }> }) {
  await requireSiteAdmin()
  const [params, initialData] = await Promise.all([searchParams, listAdminProjects()])
  const actionNew = params.action === 'new'
  return <ProjectsManager initialData={initialData} initialActionNew={actionNew} />
}
