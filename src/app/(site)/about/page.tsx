import type { Metadata } from 'next'
import { getEffectiveProfileConfig, getEffectiveSiteConfig } from '@/server/modules/settings/settings.service'
import { PageHeader } from '../_components/site/page-header'

export const metadata: Metadata = {
  title: '关于',
}

export const dynamic = 'force-dynamic'

export default async function AboutPage() {
  const [profile, site] = await Promise.all([getEffectiveProfileConfig(), getEffectiveSiteConfig()])

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 sm:gap-12">
      <PageHeader title="关于" />

      {/* 个人简介 */}
      <section className="flex max-w-[46rem] flex-col gap-5">
        <h2 className="font-serif text-2xl font-normal tracking-wide text-foreground">我在做什么</h2>
        {profile.about.length > 0 ? (
          <div className="flex flex-col gap-3 text-[15px] leading-7 text-foreground/85">
            {profile.about.map((paragraph, index) => (
              <p key={`${index}-${paragraph.slice(0, 24)}`}>{paragraph}</p>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">暂无个人简介。</p>
        )}
      </section>

      {/* 无卡片技术体系 */}
      {profile.skills.length > 0 && (
        <section className="flex flex-col gap-5 border-t border-hair pt-8">
          <h2 className="font-serif text-2xl font-normal tracking-wide text-foreground">常用技术</h2>
          <div className="grid gap-8 sm:grid-cols-3">
            {profile.skills.map((group, groupIndex) => (
              <div key={`${groupIndex}-${group.title}`} className="flex flex-col gap-3 border-t border-hair pt-4">
                <span className="font-mono text-xs font-medium tracking-wider text-primary">{group.title}</span>
                <ul className="flex flex-col gap-2 font-mono text-xs text-muted-foreground">
                  {group.items.map((item, itemIndex) => {
                    const name = typeof item === 'string' ? item : item.name
                    const href = typeof item === 'string' ? undefined : item.href
                    return (
                      <li key={`${itemIndex}-${name}`} className="flex min-w-0 items-center gap-2">
                        <span aria-hidden="true" className="size-1 shrink-0 rounded-full bg-primary/45" />
                        {href ? (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="group/ink inline-flex min-w-0 items-center gap-1 rounded-sm [overflow-wrap:anywhere] transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                          >
                            <span className="ink-line min-w-0 [overflow-wrap:anywhere]">{name}</span>
                            <span
                              aria-hidden="true"
                              className="ink-glide shrink-0 group-hover/ink:translate-x-0.5 group-hover/ink:-translate-y-0.5"
                            >
                              ↗
                            </span>
                          </a>
                        ) : (
                          <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 无按钮社交通道 */}
      <section className="flex flex-col gap-4 border-t border-hair pt-8">
        <h2 className="font-serif text-2xl font-normal tracking-wide text-foreground">找到我</h2>
        {site.social.length > 0 ? (
          <div className="flex flex-wrap gap-6">
            {site.social.map((item) => {
              const isHttp = /^https?:\/\//i.test(item.href)
              return (
                <a
                  key={`${item.name}-${item.href}`}
                  href={item.href}
                  target={isHttp ? '_blank' : undefined}
                  rel={isHttp ? 'noopener noreferrer' : undefined}
                  className="group/ink inline-flex min-h-9 items-center gap-1.5 font-mono text-xs text-foreground/85 transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  <span className="ink-line">{item.name}</span>
                  <span
                    aria-hidden="true"
                    className="ink-glide group-hover/ink:translate-x-0.5 group-hover/ink:-translate-y-0.5"
                  >
                    ↗
                  </span>
                </a>
              )
            })}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">暂无公开社交渠道。</p>
        )}
      </section>
    </div>
  )
}
