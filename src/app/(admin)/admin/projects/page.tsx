import type { Metadata } from 'next'
import { ProjectsManager } from '@/app/(site)/_components/admin/projects/projects-manager'
import { requireSiteAdmin } from '@/server/modules/auth/admin-page'
import { listAdminProjects } from '@/server/modules/projects/projects.service'

export const metadata: Metadata = { title: '项目管理' }
export const dynamic = 'force-dynamic'

export default async function AdminProjectsPage() {
  await requireSiteAdmin()
  const initialData = await listAdminProjects()
  return <ProjectsManager initialData={initialData} />
}
