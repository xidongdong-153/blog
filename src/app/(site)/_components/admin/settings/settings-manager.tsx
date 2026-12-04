'use client'

/* eslint-disable next/no-img-element */
import type {
  AdminSettingsBundle,
  AdminSettingsSection,
  EffectiveSiteConfig,
  ProfileSettingsOverride,
  SiteSettingsOverride,
  SiteSocialItem,
} from '@/lib/settings'
import type { Profile, SkillGroup } from '@/profile.config'
import { ArrowDown, ArrowUp, ImageIcon, Plus, RotateCcw, Save, Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { formatDate } from '@/lib/date'
import { isValidAvatarSource, profileSettingsInputSchema, siteSettingsInputSchema } from '@/lib/settings'
import { AiImagePicker } from '../ai/ai-image-picker'
import { shareAiImage } from '../ai/ai-request'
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
import { AdminCallout } from '../ui/callout'
import { DirtyBar, FormField } from '../ui/form-field'
import { Input } from '../ui/input'
import { AdminPageHeader } from '../ui/page-header'
import { StatusPill } from '../ui/status-pill'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs'
import { Textarea } from '../ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { settingsAdminRequest } from './settings-api'

interface EditableSocialItem extends SiteSocialItem {
  _key: string
}

interface SiteFormState {
  title: string
  description: string
  author: string
  url: string
  social: EditableSocialItem[]
}

interface EditableAboutItem {
  _key: string
  text: string
}

interface EditableSkillItem {
  _key: string
  name: string
  href: string
}

interface EditableSkillGroup {
  _key: string
  title: string
  items: EditableSkillItem[]
}

interface ProfileFormState {
  avatar: string
  location: string
  tagline: string
  about: EditableAboutItem[]
  skills: EditableSkillGroup[]
}

function toSiteForm(site: EffectiveSiteConfig, makeKey: (prefix: string) => string): SiteFormState {
  return {
    title: site.title,
    description: site.description,
    author: site.author,
    url: site.url,
    social: site.social.map((item) => ({ _key: makeKey('social'), name: item.name, href: item.href })),
  }
}

function toProfileForm(profile: Profile, makeKey: (prefix: string) => string): ProfileFormState {
  return {
    avatar: profile.avatar ?? '',
    location: profile.location,
    tagline: profile.tagline,
    about: profile.about.map((text) => ({ _key: makeKey('about'), text })),
    skills: profile.skills.map((group) => ({
      _key: makeKey('group'),
      title: group.title,
      items: group.items.map((item) =>
        typeof item === 'string'
          ? { _key: makeKey('skill'), name: item, href: '' }
          : { _key: makeKey('skill'), name: item.name, href: item.href ?? '' },
      ),
    })),
  }
}

function serializeSiteForm(form: SiteFormState): string {
  return JSON.stringify({
    title: form.title.trim(),
    description: form.description.trim(),
    author: form.author.trim(),
    url: form.url.trim().replace(/\/+$/, ''),
    social: form.social.map((item) => ({ name: item.name.trim(), href: item.href.trim() })),
  })
}

function serializeProfileForm(form: ProfileFormState): string {
  return JSON.stringify({
    avatar: form.avatar.trim() || null,
    location: form.location.trim(),
    tagline: form.tagline.trim(),
    about: form.about.map((item) => item.text.trim()),
    skills: form.skills.map((group) => ({
      title: group.title.trim(),
      items: group.items.map((item) => ({
        name: item.name.trim(),
        href: item.href.trim(),
      })),
    })),
  })
}

function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list
  const next = [...list]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

function RowReorderButtons({
  upLabel,
  downLabel,
  deleteLabel,
  disableUp,
  disableDown,
  onMoveUp,
  onMoveDown,
  onDelete,
}: {
  upLabel: string
  downLabel: string
  deleteLabel: string
  disableUp: boolean
  disableDown: boolean
  onMoveUp: () => void
  onMoveDown: () => void
  onDelete: () => void
}) {
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={disableUp ? 0 : undefined}
            className="inline-flex rounded-md focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={upLabel}
              disabled={disableUp}
              onClick={onMoveUp}
            >
              <ArrowUp className="size-3.5" aria-hidden="true" />
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent>{disableUp ? '已在第一位' : '上移'}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={disableDown ? 0 : undefined}
            className="inline-flex rounded-md focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={downLabel}
              disabled={disableDown}
              onClick={onMoveDown}
            >
              <ArrowDown className="size-3.5" aria-hidden="true" />
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent>{disableDown ? '已在最后一位' : '下移'}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={deleteLabel}
            className="text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400"
            onClick={onDelete}
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>删除</TooltipContent>
      </Tooltip>
    </>
  )
}

export function SettingsManager({ initialData }: { initialData: AdminSettingsBundle }) {
  const router = useRouter()
  const keySeqRef = useRef(0)
  const makeRowKey = (prefix: string) => {
    keySeqRef.current += 1
    return `${prefix}-${keySeqRef.current}`
  }
  const resetTriggerRef = useRef<HTMLButtonElement | null>(null)

  const [bundle, setBundle] = useState<AdminSettingsBundle>(initialData)
  const [activeTab, setActiveTab] = useState<'site' | 'profile'>('site')

  const [siteForm, setSiteForm] = useState<SiteFormState>(() => {
    let seq = 0
    return toSiteForm(initialData.site.effective, (p) => `${p}-init-${++seq}`)
  })
  const [profileForm, setProfileForm] = useState<ProfileFormState>(() => {
    let seq = 0
    return toProfileForm(initialData.profile.effective, (p) => `${p}-init-${++seq}`)
  })
  const [failedAvatarUrl, setFailedAvatarUrl] = useState('')

  const [siteError, setSiteError] = useState('')
  const [profileError, setProfileError] = useState('')
  const [savingSite, setSavingSite] = useState(false)
  const [savingProfile, setSavingProfile] = useState(false)
  const [resetTarget, setResetTarget] = useState<'site' | 'profile' | null>(null)
  const [resetting, setResetting] = useState(false)

  const siteDirty = useMemo(
    () => serializeSiteForm(siteForm) !== serializeSiteForm(toSiteForm(bundle.site.effective, (p) => p)),
    [siteForm, bundle.site.effective],
  )
  const profileDirty = useMemo(
    () => serializeProfileForm(profileForm) !== serializeProfileForm(toProfileForm(bundle.profile.effective, (p) => p)),
    [profileForm, bundle.profile.effective],
  )

  const avatarTrimmed = profileForm.avatar.trim()
  const avatarValid = isValidAvatarSource(avatarTrimmed)
  const canPreviewAvatar = Boolean(avatarTrimmed && avatarValid && failedAvatarUrl !== avatarTrimmed)

  async function handleSaveSite() {
    if (savingSite) return
    setSiteError('')

    const parsed = siteSettingsInputSchema.safeParse({
      title: siteForm.title,
      description: siteForm.description,
      author: siteForm.author,
      url: siteForm.url,
      social: siteForm.social.map(({ name, href }) => ({ name, href })),
    })

    if (!parsed.success) {
      setSiteError(parsed.error.issues.map((issue) => issue.message).join('；'))
      return
    }

    setSavingSite(true)
    try {
      const updated = await settingsAdminRequest<AdminSettingsSection<EffectiveSiteConfig, SiteSettingsOverride>>(
        '/site',
        'PUT',
        parsed.data,
      )
      setBundle((prev) => ({ ...prev, site: updated }))
      setSiteForm(toSiteForm(updated.effective, makeRowKey))
      toast.success('站点信息已保存并生效')
      router.refresh()
    } catch (cause) {
      setSiteError(cause instanceof Error ? cause.message : '保存站点信息失败，请稍后重试')
    } finally {
      setSavingSite(false)
    }
  }

  async function handleSaveProfile() {
    if (savingProfile) return
    setProfileError('')

    const skillsPayload: SkillGroup[] = profileForm.skills.map((group) => ({
      title: group.title,
      items: group.items.map((item) => {
        const href = item.href.trim()
        return href ? { name: item.name, href } : item.name
      }),
    }))

    const parsed = profileSettingsInputSchema.safeParse({
      avatar: profileForm.avatar.trim() || null,
      location: profileForm.location,
      tagline: profileForm.tagline,
      about: profileForm.about.map((item) => item.text),
      skills: skillsPayload,
    })

    if (!parsed.success) {
      setProfileError(parsed.error.issues.map((issue) => issue.message).join('；'))
      return
    }

    setSavingProfile(true)
    try {
      const updated = await settingsAdminRequest<AdminSettingsSection<Profile, ProfileSettingsOverride>>(
        '/profile',
        'PUT',
        parsed.data,
      )
      setBundle((prev) => ({ ...prev, profile: updated }))
      setProfileForm(toProfileForm(updated.effective, makeRowKey))
      setFailedAvatarUrl('')
      toast.success('个人资料与关于页配置已保存并生效')
      router.refresh()
    } catch (cause) {
      setProfileError(cause instanceof Error ? cause.message : '保存个人资料失败，请稍后重试')
    } finally {
      setSavingProfile(false)
    }
  }

  async function handleConfirmReset() {
    if (!resetTarget || resetting) return
    setResetting(true)
    try {
      if (resetTarget === 'site') {
        setSiteError('')
        const updated = await settingsAdminRequest<AdminSettingsSection<EffectiveSiteConfig, SiteSettingsOverride>>(
          '/site',
          'DELETE',
        )
        setBundle((prev) => ({ ...prev, site: updated }))
        setSiteForm(toSiteForm(updated.effective, makeRowKey))
        toast.success('站点信息已恢复为默认配置')
      } else {
        setProfileError('')
        const updated = await settingsAdminRequest<AdminSettingsSection<Profile, ProfileSettingsOverride>>(
          '/profile',
          'DELETE',
        )
        setBundle((prev) => ({ ...prev, profile: updated }))
        setProfileForm(toProfileForm(updated.effective, makeRowKey))
        setFailedAvatarUrl('')
        toast.success('个人资料已恢复为默认配置')
      }
      setResetTarget(null)
      router.refresh()
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : '恢复默认配置失败，请稍后重试'
      if (resetTarget === 'site') setSiteError(msg)
      else setProfileError(msg)
      setResetTarget(null)
    } finally {
      setResetting(false)
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="站点设置"
        meta={
          <>
            <StatusPill tone={bundle.site.hasOverride ? 'primary' : 'muted'} dot>
              站点信息：{bundle.site.hasOverride ? '已覆盖' : '默认'}
            </StatusPill>
            <StatusPill tone={bundle.profile.hasOverride ? 'primary' : 'muted'} dot>
              个人资料：{bundle.profile.hasOverride ? '已覆盖' : '默认'}
            </StatusPill>
          </>
        }
      />

      <Tabs
        value={activeTab}
        onValueChange={(value) => setActiveTab(value as 'site' | 'profile')}
        className="space-y-6"
      >
        <TabsList>
          <TabsTrigger value="site">
            <span>站点信息</span>
            {siteDirty && (
              <span aria-label="有未保存更改" className="size-1.5 rounded-full bg-amber-600 dark:bg-amber-400" />
            )}
          </TabsTrigger>
          <TabsTrigger value="profile">
            <span>个人资料与关于页</span>
            {profileDirty && (
              <span aria-label="有未保存更改" className="size-1.5 rounded-full bg-amber-600 dark:bg-amber-400" />
            )}
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: 站点信息 */}
        <TabsContent value="site" className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hair bg-card/75 px-4 py-3 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-2">
              <span>当前状态：{bundle.site.hasOverride ? '使用数据库覆盖配置' : '使用 src/site.config.ts 默认值'}</span>
              {bundle.site.updatedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">上次保存于 {formatDate(bundle.site.updatedAt)}</span>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={!bundle.site.hasOverride || savingSite}
                onClick={(event) => {
                  resetTriggerRef.current = event.currentTarget
                  setResetTarget('site')
                }}
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                <span>恢复默认</span>
              </Button>
              <Button size="sm" disabled={!siteDirty} pending={savingSite} onClick={handleSaveSite}>
                <Save className="size-3.5" aria-hidden="true" />
                <span>保存站点信息</span>
              </Button>
            </div>
          </div>

          {siteError && (
            <AdminCallout tone="error" title="站点信息校验未通过">
              {siteError}
            </AdminCallout>
          )}

          <div className="space-y-6 rounded-xl border border-hair bg-card/75 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="站点标题" htmlFor="site-title" required hint="浏览器标签页、页头与页脚使用">
                <Input
                  id="site-title"
                  value={siteForm.title}
                  maxLength={80}
                  onChange={(e) => setSiteForm((prev) => ({ ...prev, title: e.target.value }))}
                />
              </FormField>

              <FormField label="站点作者" htmlFor="site-author" required hint="用于首页署名、页脚版权及文章落款">
                <Input
                  id="site-author"
                  value={siteForm.author}
                  maxLength={50}
                  onChange={(e) => setSiteForm((prev) => ({ ...prev, author: e.target.value }))}
                />
              </FormField>
            </div>

            <FormField
              label="正式域名"
              htmlFor="site-url"
              required
              hint="用于 RSS、站点地图、SEO 元数据与文章永久链接，保存时会自动去除末尾斜杠"
            >
              <Input
                id="site-url"
                type="url"
                value={siteForm.url}
                maxLength={200}
                placeholder="https://xdd.ink"
                className="font-mono text-xs"
                onChange={(e) => setSiteForm((prev) => ({ ...prev, url: e.target.value }))}
              />
            </FormField>

            <FormField
              label="站点简介"
              htmlFor="site-description"
              required
              hint={`展示于首页 Hero、SEO Meta、RSS 与友链信息（${siteForm.description.trim().length} / 300）`}
            >
              <Textarea
                id="site-description"
                value={siteForm.description}
                maxLength={300}
                rows={3}
                onChange={(e) => setSiteForm((prev) => ({ ...prev, description: e.target.value }))}
              />
            </FormField>

            <div className="space-y-3 border-t border-hair pt-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-medium text-foreground">社交链接</h2>
                  <p className="text-xs text-muted-foreground">
                    展示在页脚「联系与订阅」、联系页、关于页与首页 GitHub 图标入口。
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={siteForm.social.length >= 20}
                  onClick={() =>
                    setSiteForm((prev) => ({
                      ...prev,
                      social: [...prev.social, { _key: makeRowKey('social'), name: '', href: '' }],
                    }))
                  }
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>添加链接</span>
                </Button>
              </div>

              {siteForm.social.length === 0 ? (
                <p className="rounded-md border border-hair bg-muted/25 px-3 py-4 text-center text-xs text-muted-foreground">
                  暂无社交链接，点击右上角「添加链接」新增。
                </p>
              ) : (
                <div className="space-y-2.5">
                  {siteForm.social.map((item, idx) => (
                    <div
                      key={item._key}
                      className="flex flex-col gap-2 rounded-md border border-hair bg-background/60 p-3 sm:flex-row sm:items-center"
                    >
                      <Input
                        value={item.name}
                        maxLength={40}
                        placeholder="名称，如 GitHub"
                        aria-label={`第 ${idx + 1} 条社交链接名称`}
                        className="sm:w-44"
                        onChange={(e) =>
                          setSiteForm((prev) => ({
                            ...prev,
                            social: prev.social.map((entry, i) =>
                              i === idx ? { ...entry, name: e.target.value } : entry,
                            ),
                          }))
                        }
                      />
                      <Input
                        value={item.href}
                        maxLength={500}
                        placeholder="https://... 或 mailto:..."
                        aria-label={`第 ${idx + 1} 条社交链接地址`}
                        className="flex-1 font-mono text-xs"
                        onChange={(e) =>
                          setSiteForm((prev) => ({
                            ...prev,
                            social: prev.social.map((entry, i) =>
                              i === idx ? { ...entry, href: e.target.value } : entry,
                            ),
                          }))
                        }
                      />
                      <div className="flex shrink-0 items-center justify-end gap-1">
                        <RowReorderButtons
                          upLabel={`上移第 ${idx + 1} 条链接`}
                          downLabel={`下移第 ${idx + 1} 条链接`}
                          deleteLabel={`删除第 ${idx + 1} 条链接`}
                          disableUp={idx === 0}
                          disableDown={idx === siteForm.social.length - 1}
                          onMoveUp={() =>
                            setSiteForm((prev) => ({ ...prev, social: moveItem(prev.social, idx, idx - 1) }))
                          }
                          onMoveDown={() =>
                            setSiteForm((prev) => ({ ...prev, social: moveItem(prev.social, idx, idx + 1) }))
                          }
                          onDelete={() =>
                            setSiteForm((prev) => ({
                              ...prev,
                              social: prev.social.filter((_, i) => i !== idx),
                            }))
                          }
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <DirtyBar
            visible={siteDirty}
            message="「站点信息」有未保存的更改"
            pending={savingSite}
            onDiscard={() => {
              setSiteForm(toSiteForm(bundle.site.effective, makeRowKey))
              setSiteError('')
            }}
            onSave={handleSaveSite}
            saveLabel="保存站点信息"
          />
        </TabsContent>

        {/* Tab 2: 个人资料与关于页 */}
        <TabsContent value="profile" className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hair bg-card/75 px-4 py-3 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-2">
              <span>
                当前状态：{bundle.profile.hasOverride ? '使用数据库覆盖配置' : '使用 src/profile.config.ts 默认值'}
              </span>
              {bundle.profile.updatedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">上次保存于 {formatDate(bundle.profile.updatedAt)}</span>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={!bundle.profile.hasOverride || savingProfile}
                onClick={(event) => {
                  resetTriggerRef.current = event.currentTarget
                  setResetTarget('profile')
                }}
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                <span>恢复默认</span>
              </Button>
              <Button size="sm" disabled={!profileDirty} pending={savingProfile} onClick={handleSaveProfile}>
                <Save className="size-3.5" aria-hidden="true" />
                <span>保存个人资料</span>
              </Button>
            </div>
          </div>

          {profileError && (
            <AdminCallout tone="error" title="个人资料校验未通过">
              {profileError}
            </AdminCallout>
          )}

          <div className="space-y-6 rounded-xl border border-hair bg-card/75 p-5">
            {/* 头像编辑与实时预览 */}
            <div className="flex flex-col gap-4 border-b border-hair pb-5 sm:flex-row sm:items-start">
              <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-hair bg-muted/40">
                {canPreviewAvatar ? (
                  <img
                    src={avatarTrimmed}
                    alt="头像预览"
                    className="size-full object-cover"
                    onError={() => setFailedAvatarUrl(avatarTrimmed)}
                  />
                ) : (
                  <span className="font-serif text-xl font-medium text-foreground">
                    {(siteForm.author.trim() || bundle.site.effective.author).slice(0, 1)}
                  </span>
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="profile-avatar" className="text-xs font-medium text-foreground">
                    头像路径
                  </label>
                  <div className="flex items-center gap-2">
                    <AiImagePicker
                      label="从素材库选择头像"
                      disabled={savingProfile}
                      onPick={(image, url) => {
                        setFailedAvatarUrl('')
                        setProfileForm((prev) => ({ ...prev, avatar: url }))
                        void shareAiImage(image.assetId).catch(() => {})
                      }}
                    >
                      <Button type="button" variant="outline" size="sm" disabled={savingProfile}>
                        <ImageIcon className="size-3.5" aria-hidden="true" />
                        <span>从素材库选择</span>
                      </Button>
                    </AiImagePicker>
                    {profileForm.avatar && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setFailedAvatarUrl('')
                          setProfileForm((prev) => ({ ...prev, avatar: '' }))
                        }}
                      >
                        清空头像
                      </Button>
                    )}
                  </div>
                </div>
                <Input
                  id="profile-avatar"
                  value={profileForm.avatar}
                  maxLength={500}
                  placeholder="/avatar.jpg 或 https://...（留空则显示作者首字占位）"
                  className="font-mono text-xs"
                  aria-invalid={!avatarValid || undefined}
                  onChange={(e) => {
                    setFailedAvatarUrl('')
                    setProfileForm((prev) => ({ ...prev, avatar: e.target.value }))
                  }}
                />
                {!avatarValid && (
                  <p role="alert" className="text-xs text-destructive">
                    头像需为有效的 http(s):// 地址或站内相对路径（以 / 开头）
                  </p>
                )}
                {avatarTrimmed && avatarValid && failedAvatarUrl === avatarTrimmed && (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    当前头像预览加载失败，请确认路径是否可访问。
                  </p>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="所在城市" htmlFor="profile-location" hint="展示于首页 Hero 顶部工位状态行">
                <Input
                  id="profile-location"
                  value={profileForm.location}
                  maxLength={60}
                  placeholder="例如：上海"
                  onChange={(e) => setProfileForm((prev) => ({ ...prev, location: e.target.value }))}
                />
              </FormField>

              <FormField label="英文标语" htmlFor="profile-tagline" hint="个人英文简介">
                <Input
                  id="profile-tagline"
                  value={profileForm.tagline}
                  maxLength={200}
                  placeholder="Full-stack developer working with TypeScript."
                  onChange={(e) => setProfileForm((prev) => ({ ...prev, tagline: e.target.value }))}
                />
              </FormField>
            </div>

            {/* 自我介绍多段落 */}
            <div className="space-y-3 border-t border-hair pt-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-medium text-foreground">自我介绍（/about）</h2>
                  <p className="text-xs text-muted-foreground">按段落渲染在关于页「我在做什么」区块。</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={profileForm.about.length >= 20}
                  onClick={() =>
                    setProfileForm((prev) => ({
                      ...prev,
                      about: [...prev.about, { _key: makeRowKey('about'), text: '' }],
                    }))
                  }
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>添加段落</span>
                </Button>
              </div>

              {profileForm.about.length === 0 ? (
                <p className="rounded-md border border-hair bg-muted/25 px-3 py-4 text-center text-xs text-muted-foreground">
                  暂无段落，点击右上角「添加段落」编写自我介绍。
                </p>
              ) : (
                <div className="space-y-3">
                  {profileForm.about.map((paragraph, idx) => (
                    <div key={paragraph._key} className="space-y-2 rounded-md border border-hair bg-background/60 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs text-muted-foreground">第 {idx + 1} 段</span>
                        <div className="flex items-center gap-1">
                          <RowReorderButtons
                            upLabel={`上移第 ${idx + 1} 段`}
                            downLabel={`下移第 ${idx + 1} 段`}
                            deleteLabel={`删除第 ${idx + 1} 段`}
                            disableUp={idx === 0}
                            disableDown={idx === profileForm.about.length - 1}
                            onMoveUp={() =>
                              setProfileForm((prev) => ({ ...prev, about: moveItem(prev.about, idx, idx - 1) }))
                            }
                            onMoveDown={() =>
                              setProfileForm((prev) => ({ ...prev, about: moveItem(prev.about, idx, idx + 1) }))
                            }
                            onDelete={() =>
                              setProfileForm((prev) => ({
                                ...prev,
                                about: prev.about.filter((_, i) => i !== idx),
                              }))
                            }
                          />
                        </div>
                      </div>
                      <Textarea
                        value={paragraph.text}
                        maxLength={1000}
                        rows={2}
                        placeholder="输入一段个人简介…"
                        aria-label={`自我介绍第 ${idx + 1} 段`}
                        onChange={(e) =>
                          setProfileForm((prev) => ({
                            ...prev,
                            about: prev.about.map((item, i) => (i === idx ? { ...item, text: e.target.value } : item)),
                          }))
                        }
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 常用技术分组与技能项 */}
            <div className="space-y-3 border-t border-hair pt-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-medium text-foreground">常用技术分组（/about）</h2>
                  <p className="text-xs text-muted-foreground">支持分栏展示与为单个技能项配置可选外部链接。</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={profileForm.skills.length >= 12}
                  onClick={() =>
                    setProfileForm((prev) => ({
                      ...prev,
                      skills: [
                        ...prev.skills,
                        {
                          _key: makeRowKey('group'),
                          title: '',
                          items: [{ _key: makeRowKey('skill'), name: '', href: '' }],
                        },
                      ],
                    }))
                  }
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>添加分组</span>
                </Button>
              </div>

              {profileForm.skills.length === 0 ? (
                <p className="rounded-md border border-hair bg-muted/25 px-3 py-4 text-center text-xs text-muted-foreground">
                  暂无技术分组，点击右上角「添加分组」新增。
                </p>
              ) : (
                <div className="space-y-4">
                  {profileForm.skills.map((group, groupIdx) => (
                    <div key={group._key} className="space-y-3 rounded-lg border border-hair bg-background/60 p-4">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <Input
                          value={group.title}
                          maxLength={60}
                          placeholder="分组标题，如：网页 / 前端"
                          aria-label={`第 ${groupIdx + 1} 个技术分组标题`}
                          className="flex-1 font-medium"
                          onChange={(e) =>
                            setProfileForm((prev) => ({
                              ...prev,
                              skills: prev.skills.map((g, i) => (i === groupIdx ? { ...g, title: e.target.value } : g)),
                            }))
                          }
                        />
                        <div className="flex shrink-0 items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={group.items.length >= 40}
                            onClick={() =>
                              setProfileForm((prev) => ({
                                ...prev,
                                skills: prev.skills.map((g, i) =>
                                  i === groupIdx
                                    ? {
                                        ...g,
                                        items: [...g.items, { _key: makeRowKey('skill'), name: '', href: '' }],
                                      }
                                    : g,
                                ),
                              }))
                            }
                          >
                            <Plus className="size-3.5" aria-hidden="true" />
                            <span>添加技能</span>
                          </Button>
                          <RowReorderButtons
                            upLabel={`上移第 ${groupIdx + 1} 组`}
                            downLabel={`下移第 ${groupIdx + 1} 组`}
                            deleteLabel={`删除第 ${groupIdx + 1} 组`}
                            disableUp={groupIdx === 0}
                            disableDown={groupIdx === profileForm.skills.length - 1}
                            onMoveUp={() =>
                              setProfileForm((prev) => ({
                                ...prev,
                                skills: moveItem(prev.skills, groupIdx, groupIdx - 1),
                              }))
                            }
                            onMoveDown={() =>
                              setProfileForm((prev) => ({
                                ...prev,
                                skills: moveItem(prev.skills, groupIdx, groupIdx + 1),
                              }))
                            }
                            onDelete={() =>
                              setProfileForm((prev) => ({
                                ...prev,
                                skills: prev.skills.filter((_, i) => i !== groupIdx),
                              }))
                            }
                          />
                        </div>
                      </div>

                      {group.items.length === 0 ? (
                        <p className="text-xs text-muted-foreground">当前分组暂无技能项。</p>
                      ) : (
                        <div className="space-y-2 border-t border-hair pt-3">
                          {group.items.map((item, itemIdx) => (
                            <div key={item._key} className="flex flex-col gap-2 sm:flex-row sm:items-center">
                              <Input
                                value={item.name}
                                maxLength={60}
                                placeholder="技能名称，如 TypeScript"
                                aria-label={`第 ${groupIdx + 1} 组第 ${itemIdx + 1} 项名称`}
                                className="sm:w-48"
                                onChange={(e) =>
                                  setProfileForm((prev) => ({
                                    ...prev,
                                    skills: prev.skills.map((g, gi) =>
                                      gi === groupIdx
                                        ? {
                                            ...g,
                                            items: g.items.map((entry, ii) =>
                                              ii === itemIdx ? { ...entry, name: e.target.value } : entry,
                                            ),
                                          }
                                        : g,
                                    ),
                                  }))
                                }
                              />
                              <Input
                                value={item.href}
                                maxLength={500}
                                placeholder="可选链接，如 https://..."
                                aria-label={`第 ${groupIdx + 1} 组第 ${itemIdx + 1} 项链接`}
                                className="flex-1 font-mono text-xs"
                                onChange={(e) =>
                                  setProfileForm((prev) => ({
                                    ...prev,
                                    skills: prev.skills.map((g, gi) =>
                                      gi === groupIdx
                                        ? {
                                            ...g,
                                            items: g.items.map((entry, ii) =>
                                              ii === itemIdx ? { ...entry, href: e.target.value } : entry,
                                            ),
                                          }
                                        : g,
                                    ),
                                  }))
                                }
                              />
                              <div className="flex shrink-0 items-center justify-end gap-1">
                                <RowReorderButtons
                                  upLabel={`上移技能 ${item.name || itemIdx + 1}`}
                                  downLabel={`下移技能 ${item.name || itemIdx + 1}`}
                                  deleteLabel={`删除技能 ${item.name || itemIdx + 1}`}
                                  disableUp={itemIdx === 0}
                                  disableDown={itemIdx === group.items.length - 1}
                                  onMoveUp={() =>
                                    setProfileForm((prev) => ({
                                      ...prev,
                                      skills: prev.skills.map((g, gi) =>
                                        gi === groupIdx ? { ...g, items: moveItem(g.items, itemIdx, itemIdx - 1) } : g,
                                      ),
                                    }))
                                  }
                                  onMoveDown={() =>
                                    setProfileForm((prev) => ({
                                      ...prev,
                                      skills: prev.skills.map((g, gi) =>
                                        gi === groupIdx ? { ...g, items: moveItem(g.items, itemIdx, itemIdx + 1) } : g,
                                      ),
                                    }))
                                  }
                                  onDelete={() =>
                                    setProfileForm((prev) => ({
                                      ...prev,
                                      skills: prev.skills.map((g, gi) =>
                                        gi === groupIdx
                                          ? { ...g, items: g.items.filter((_, ii) => ii !== itemIdx) }
                                          : g,
                                      ),
                                    }))
                                  }
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <DirtyBar
            visible={profileDirty}
            message="「个人资料与关于页」有未保存的更改"
            pending={savingProfile}
            onDiscard={() => {
              setProfileForm(toProfileForm(bundle.profile.effective, makeRowKey))
              setProfileError('')
              setFailedAvatarUrl('')
            }}
            onSave={handleSaveProfile}
            saveLabel="保存个人资料"
          />
        </TabsContent>
      </Tabs>

      <AlertDialog
        triggerRef={resetTriggerRef}
        open={Boolean(resetTarget)}
        onOpenChange={(next) => {
          if (!next && !resetting) setResetTarget(null)
        }}
      >
        <AlertDialogContent className="font-sans">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {resetTarget === 'site' ? '恢复「站点信息」默认配置' : '恢复「个人资料与关于页」默认配置'}
            </AlertDialogTitle>
            <AlertDialogDescription className="leading-relaxed">
              {resetTarget === 'site'
                ? '确认清除数据库中已保存的「站点信息」自定义覆盖？恢复后全站标题、简介、作者、域名与社交链接将立即回退为 src/site.config.ts 的静态默认值，且无法撤销。'
                : '确认清除数据库中已保存的「个人资料与关于页」自定义覆盖？恢复后头像、城市、标语、自我介绍与常用技术将立即回退为 src/profile.config.ts 的静态默认值，且无法撤销。'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={resetting}>取消</AlertDialogCancel>
            <Button variant="destructive" pending={resetting} onClick={handleConfirmReset}>
              确认恢复默认
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
