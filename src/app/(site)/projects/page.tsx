import type { Metadata } from 'next'
import type { ProjectStatus } from '@/lib/projects'
import Link from 'next/link'
import { PROJECT_STATUS_LABELS } from '@/lib/projects'
import { listPublicProjects } from '@/server/modules/projects/projects.service'
import { PageHeader } from '../_components/site/page-header'

export const metadata: Metadata = {
  title: '项目',
}

export const dynamic = 'force-dynamic'

const STATUS_CLASS: Record<ProjectStatus, string> = {
  active: 'text-emerald-700 dark:text-emerald-400',
  maintained: 'text-primary',
  experimental: 'text-amber-700 dark:text-amber-400',
  archived: 'text-muted-foreground',
}

export default async function ProjectsPage() {
  const projects = await listPublicProjects()

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 sm:gap-12">
      <PageHeader title="项目" />

      {projects.length === 0 ? (
        <p className="py-8 text-sm text-muted-foreground">暂无公开项目。</p>
      ) : (
        /* 双栏无框项目网格 */
        <div className="grid gap-x-12 gap-y-8 sm:grid-cols-2">
          {projects.map((project) => {
            const statusLabel = PROJECT_STATUS_LABELS[project.status]
            const statusClass = STATUS_CLASS[project.status]
            const isInternalHref = Boolean(project.href?.startsWith('/'))

            return (
              <article key={project.id} className="flex min-w-0 flex-col justify-between border-b border-hair pb-7">
                <div className="flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <h2 className="min-w-0 font-serif text-xl font-medium tracking-tight text-foreground [overflow-wrap:anywhere]">
                      {project.href ? (
                        isInternalHref ? (
                          <Link
                            href={project.href}
                            className="ink-link inline-block rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                          >
                            {project.title}
                          </Link>
                        ) : (
                          <a
                            href={project.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ink-link inline-block rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                          >
                            {project.title}
                          </a>
                        )
                      ) : (
                        <span>{project.title}</span>
                      )}
                    </h2>

                    <div className="flex shrink-0 items-center gap-2 font-mono text-xs text-muted-foreground/75">
                      <span className={statusClass}>{statusLabel}</span>
                      {project.period && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{project.period}</span>
                        </>
                      )}
                    </div>
                  </div>

                  {project.description && (
                    <p className="text-sm leading-relaxed text-muted-foreground">{project.description}</p>
                  )}
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <div className="flex flex-wrap gap-x-2.5 gap-y-1 font-mono text-xs text-muted-foreground/75">
                    {project.tags.map((tag) => (
                      <span key={tag} className="select-none">
                        #{tag}
                      </span>
                    ))}
                  </div>

                  {project.github && (
                    <div className="flex flex-wrap items-center gap-5 font-mono text-xs">
                      <a
                        href={project.github}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group/ink inline-flex min-h-9 items-center gap-1 rounded-sm text-muted-foreground transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                      >
                        <span className="ink-line">源码</span>
                        <span
                          aria-hidden="true"
                          className="ink-glide group-hover/ink:translate-x-0.5 group-hover/ink:-translate-y-0.5"
                        >
                          ↗
                        </span>
                      </a>
                    </div>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
