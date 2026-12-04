'use client'

import type { SetStateAction } from 'react'
import type { AiCapabilitySection } from './ai-capability-directory'
import type { ArticleToolDto, SiteAiAgentDto } from '@/lib/ai-article-agent'
import type { AiMcpConnectionDto, AiSkillDto } from '@/lib/ai-capabilities'
import type { AiImageConfigDto } from '@/lib/ai-images'
import type { AiTextModelDto } from '@/server/modules/ai/text-model/summary-config.types'
import { useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog'
import { Button } from '../ui/button'
import { AdminPageHeader } from '../ui/page-header'
import { StatusPill } from '../ui/status-pill'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs'
import { AiAgentManagement } from './ai-agent-management'
import { AiCapabilityManagement } from './ai-capability-management'
import { AiConversation } from './ai-conversation'
import { AiModelManagement } from './ai-model-management'
import { aiRequest } from './ai-request'
import { isReadyTextModel, useAiSession } from './use-ai-session'

const workspaceTabs = [
  { id: 'chat', label: '临时会话' },
  { id: 'agents', label: 'Agent 管理' },
  { id: 'models', label: '模型配置' },
  { id: 'capabilities', label: '工具与技能' },
] as const

type WorkspaceTab = (typeof workspaceTabs)[number]['id']
type SelectionTab = 'agents' | 'models'
interface Selection {
  id: string | null
  nonce: number
}
interface SessionChange {
  agent?: SiteAiAgentDto
}

interface LeaveTarget {
  href: string
  historyKey?: string
}

// Navigation API 尚未由当前 TypeScript DOM 类型声明。
interface HistoryNavigation extends EventTarget {
  traverseTo: (key: string) => { committed: Promise<unknown>; finished: Promise<unknown> }
}

interface HistoryNavigateEvent extends Event {
  navigationType: string
  destination: { key: string; url: string; sameDocument: boolean }
}

function getHistoryNavigation() {
  return (window as Window & { navigation?: HistoryNavigation }).navigation
}

function getWorkspaceTab(param: string | null): WorkspaceTab {
  if (param === 'agents' || param === 'capabilities') return param
  return param === 'models' || param === 'model' || param === 'images' ? 'models' : 'chat'
}

function isWorkspaceLink(url: URL) {
  return url.origin === window.location.origin && url.pathname === window.location.pathname
}

/** 站长 AI 工作台，保持各 Tab 的草稿、预览与临时会话。 */
export function AiWorkspace({
  initialAgents,
  initialModels,
  initialImageConfig,
  initialMcpConnections,
  initialSkills,
  webSearchAvailable,
  tools,
  defaultSystemPrompt,
  masterKeyAvailable,
}: {
  initialAgents: SiteAiAgentDto[]
  initialModels: AiTextModelDto[]
  initialImageConfig: AiImageConfigDto | null
  initialMcpConnections: AiMcpConnectionDto[]
  initialSkills: AiSkillDto[]
  webSearchAvailable: boolean
  tools: ArticleToolDto[]
  defaultSystemPrompt: string
  masterKeyAvailable: boolean
}) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const tabParam = searchParams.get('tab')
  const activeTab = getWorkspaceTab(tabParam)
  const [agents, setAgents] = useState(initialAgents)
  const [models, setModels] = useState(initialModels)
  const [imageConfig, setImageConfig] = useState(initialImageConfig)
  const [mcpConnections, setMcpConnections] = useState(initialMcpConnections)
  const [skills, setSkills] = useState(initialSkills)
  const [selectedAgent, setSelectedAgent] = useState(() => searchParams.get('agent'))
  const [selectedModel, setSelectedModel] = useState(() =>
    tabParam === 'images' ? 'images' : searchParams.get('model'),
  )
  const [requestedAgent, setRequestedAgent] = useState<Selection>()
  const [requestedModel, setRequestedModel] = useState<Selection>()
  const [requestedCapability, setRequestedCapability] = useState<{ section: AiCapabilitySection; nonce: number }>()
  const [agentDirty, setAgentDirty] = useState(false)
  const [modelDirty, setModelDirty] = useState(false)
  const [capabilityDirty, setCapabilityDirty] = useState(false)
  const [pendingSession, setPendingSession] = useState<SessionChange | null>(null)
  const [pendingLeave, setPendingLeave] = useState<(LeaveTarget & { description: string }) | null>(null)
  const [leaving, setLeaving] = useState(false)
  const sessionTrigger = useRef<HTMLElement>(null)
  const leaveTrigger = useRef<HTMLElement>(null)
  const requestedFocus = useRef<WorkspaceTab | null>(null)
  const elements = useRef<Partial<Record<WorkspaceTab, HTMLButtonElement>>>({})
  const nextSelection = useRef(0)
  const agentsGeneration = useRef(0)
  const approvedExternalNavigation = useRef(false)
  const approvedHistoryKey = useRef<string>(null)
  const leaveRisk = useRef<{ dirty: boolean; draftKeys: string[] }>({ dirty: false, draftKeys: [] })
  const defaultModel = models.find((model) => model.isDefault)
  const defaultModelReady = isReadyTextModel(defaultModel)
  const imageReady = Boolean(masterKeyAvailable && imageConfig?.hasCredential && imageConfig.modelId)

  const navigateAway = useCallback(
    (href: string) => {
      const url = new URL(href, window.location.href)
      if (url.origin === window.location.origin) {
        router.push(`${url.pathname}${url.search}${url.hash}`)
      } else {
        approvedExternalNavigation.current = true
        window.location.assign(url.href)
      }
    },
    [router],
  )

  async function confirmLeave(target: LeaveTarget) {
    if (!target.historyKey) {
      setPendingLeave(null)
      navigateAway(target.href)
      return
    }
    const navigation = getHistoryNavigation()
    if (!navigation) {
      setPendingLeave(null)
      return
    }
    setLeaving(true)
    approvedHistoryKey.current = target.historyKey
    try {
      const { committed, finished } = navigation.traverseTo(target.historyKey)
      await Promise.all([committed, finished])
      setPendingLeave(null)
    } catch {
      toast.error('无法返回该历史页面，请重试。')
    } finally {
      approvedHistoryKey.current = null
      setLeaving(false)
    }
  }

  const openLeaveDialog = useCallback((target: LeaveTarget, trigger: HTMLElement | null, savedDraft?: string) => {
    const { dirty, draftKeys } = leaveRisk.current
    const hasDrafts = draftKeys.some((key) => key !== savedDraft)
    if (!dirty && !hasDrafts) return false
    leaveTrigger.current = trigger
    const description =
      dirty && hasDrafts
        ? '离开会丢失未保存的配置更改和会话初稿。'
        : dirty
          ? '离开会丢失未保存的配置更改。'
          : '离开会丢失会话中尚未保存为工作稿的文章初稿。'
    setPendingLeave({ ...target, description })
    return true
  }, [])

  const openDraft = useCallback(
    (id: string, key: string) => {
      const href = `/admin/posts/${encodeURIComponent(id)}/edit`
      const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
      if (!openLeaveDialog({ href }, trigger, key)) navigateAway(href)
    },
    [navigateAway, openLeaveDialog],
  )
  const session = useAiSession({ agents, models, webSearchAvailable, onOpenDraft: openDraft })

  const configurationDirty = agentDirty || modelDirty || capabilityDirty
  useEffect(() => {
    leaveRisk.current = { dirty: configurationDirty, draftKeys: session.unsavedDrafts.map((draft) => draft.key) }
  }, [configurationDirty, session.unsavedDrafts])

  const needsLeaveConfirmation = configurationDirty || session.unsavedDrafts.length > 0
  useEffect(() => {
    if (!needsLeaveConfirmation) return
    function beforeUnload(event: BeforeUnloadEvent) {
      if (approvedExternalNavigation.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    function onClick(event: MouseEvent) {
      if (
        event.button !== 0 ||
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey
      ) {
        return
      }
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (
        !(anchor instanceof HTMLAnchorElement) ||
        (anchor.target && anchor.target !== '_self') ||
        anchor.hasAttribute('download')
      ) {
        return
      }
      const url = new URL(anchor.href, window.location.href)
      if (!['http:', 'https:'].includes(url.protocol) || isWorkspaceLink(url)) return
      if (!openLeaveDialog({ href: url.href }, anchor)) return
      event.preventDefault()
      event.stopPropagation()
    }
    function beforeNavigate(event: Event) {
      const href = (event as CustomEvent<{ href?: string }>).detail?.href
      if (!href) return
      const url = new URL(href, window.location.href)
      if (!['http:', 'https:'].includes(url.protocol) || isWorkspaceLink(url)) return
      const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
      if (openLeaveDialog({ href: url.href }, trigger)) event.preventDefault()
    }
    function beforeHistoryNavigate(event: Event) {
      const { navigationType, destination } = event as HistoryNavigateEvent
      if (navigationType !== 'traverse' || !event.cancelable || !destination.sameDocument) return
      const { key, url } = destination
      if (!key || key === approvedHistoryKey.current || isWorkspaceLink(new URL(url))) return
      const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
      if (openLeaveDialog({ href: url, historyKey: key }, trigger)) event.preventDefault()
    }
    // 跨文档导航由 beforeunload 处理。同文档的确认复用原历史条目。
    const historyNavigation = getHistoryNavigation()
    historyNavigation?.addEventListener('navigate', beforeHistoryNavigate)
    window.addEventListener('beforeunload', beforeUnload)
    document.addEventListener('click', onClick, true)
    window.addEventListener('admin:before-navigate', beforeNavigate)
    return () => {
      historyNavigation?.removeEventListener('navigate', beforeHistoryNavigate)
      window.removeEventListener('beforeunload', beforeUnload)
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('admin:before-navigate', beforeNavigate)
    }
  }, [needsLeaveConfirmation, openLeaveDialog])

  useEffect(() => {
    if (requestedFocus.current !== activeTab) return
    requestedFocus.current = null
    elements.current[activeTab]?.focus({ preventScroll: true })
  }, [activeTab])

  const navigateTab = useCallback((tab: WorkspaceTab, id: string | null, focusTab = false) => {
    const url = new URL(window.location.href)
    const previousTab = getWorkspaceTab(url.searchParams.get('tab'))
    url.searchParams.delete('agent')
    url.searchParams.delete('model')
    if (tab === 'chat') {
      url.searchParams.delete('tab')
    } else {
      url.searchParams.set('tab', tab)
      if (id !== null && (tab === 'agents' || tab === 'models')) {
        url.searchParams.set(tab === 'agents' ? 'agent' : 'model', id)
      }
    }
    if (tab !== previousTab) {
      if (focusTab) requestedFocus.current = tab
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    if (url.href !== window.location.href) window.history.replaceState(null, '', url)
  }, [])

  function switchTab(tab: WorkspaceTab) {
    navigateTab(tab, tab === 'agents' ? selectedAgent : tab === 'models' ? selectedModel : null)
  }

  const selectEntry = useCallback(
    (tab: SelectionTab, id: string | null) => {
      if (tab === 'agents') setSelectedAgent(id)
      else setSelectedModel(id)
      const param = new URL(window.location.href).searchParams.get('tab')
      if (getWorkspaceTab(param) === tab) navigateTab(tab, id)
    },
    [navigateTab],
  )

  const onSelectAgent = useCallback((id: string | null) => selectEntry('agents', id), [selectEntry])
  const onSelectModel = useCallback((id: string | null) => selectEntry('models', id), [selectEntry])
  const openAgent = useCallback(
    (id?: string) => {
      if (id !== undefined) setRequestedAgent({ id, nonce: ++nextSelection.current })
      navigateTab('agents', selectedAgent, true)
    },
    [navigateTab, selectedAgent],
  )
  const openModel = useCallback(
    (id?: string) => {
      if (id !== undefined) setRequestedModel({ id, nonce: ++nextSelection.current })
      navigateTab('models', selectedModel, true)
    },
    [navigateTab, selectedModel],
  )

  const openCapabilities = useCallback(
    (section?: AiCapabilitySection) => {
      if (section) setRequestedCapability({ section, nonce: ++nextSelection.current })
      navigateTab('capabilities', null, true)
    },
    [navigateTab],
  )

  const updateAgents = useCallback((next: SetStateAction<SiteAiAgentDto[]>) => {
    agentsGeneration.current += 1
    setAgents(next)
  }, [])
  const refreshAgents = useCallback(async () => {
    let generation: number
    let updated: SiteAiAgentDto[]
    do {
      generation = agentsGeneration.current
      updated = await aiRequest<SiteAiAgentDto[]>('/agents')
    } while (generation !== agentsGeneration.current)
    setAgents(updated)
  }, [])

  function changeSession(change: SessionChange) {
    if (session.reset(change.agent) && change.agent) navigateTab('chat', null, true)
  }

  function requestSessionChange(change: SessionChange, trigger?: HTMLElement | null) {
    if (session.cannotReset) return
    if (session.hasContent) {
      sessionTrigger.current = trigger ?? null
      setPendingSession(change)
    } else {
      changeSession(change)
    }
  }

  function tryAgent(next: SiteAiAgentDto, trigger?: HTMLElement | null) {
    if (session.cannotReset) return
    if (next.id !== session.agentId) {
      requestSessionChange({ agent: next }, trigger)
      return
    }
    session.noteAgentConfig(next)
    navigateTab('chat', null, true)
  }

  return (
    <>
      <Tabs
        value={activeTab}
        activationMode="manual"
        onValueChange={(value) => switchTab(getWorkspaceTab(value))}
        className={cn(
          'min-w-0 gap-3',
          activeTab === 'chat' ? 'min-h-[33rem] lg:h-[max(33rem,calc(100dvh-5.25rem))] lg:min-h-0' : 'pb-10',
        )}
      >
        <AdminPageHeader
          title="AI 工作台"
          className="shrink-0 gap-x-4 gap-y-0 pb-0 sm:justify-start [&>div:last-child]:min-w-0 [&>div:last-child]:shrink"
          actions={
            <>
              <TabsList
                variant="line"
                aria-label="AI 工作台"
                className="max-w-full justify-start gap-0 p-0 max-[379px]:grid max-[379px]:w-full max-[379px]:grid-cols-2"
              >
                {workspaceTabs.map(({ id, label }) => (
                  <TabsTrigger
                    key={id}
                    value={id}
                    ref={(element) => {
                      if (element) elements.current[id] = element
                    }}
                    className="min-h-11 px-2.5 sm:px-3"
                  >
                    {label}
                  </TabsTrigger>
                ))}
              </TabsList>
              {!defaultModelReady && (
                <Button variant="ghost" onClick={() => openModel(defaultModel?.id)} className="min-h-11 px-1.5">
                  <StatusPill tone="warn">{defaultModel ? '默认模型待验证' : '未配置默认模型'}</StatusPill>
                </Button>
              )}
            </>
          }
        />
        <TabsContent
          value="chat"
          forceMount
          className="flex min-h-0 min-w-0 flex-1 flex-col data-[state=inactive]:hidden"
        >
          <AiConversation
            active={activeTab === 'chat'}
            session={session}
            agents={agents}
            models={models}
            tools={tools}
            imageReady={imageReady}
            webSearchAvailable={webSearchAvailable}
            onSelectAgent={tryAgent}
            onOpenAgent={openAgent}
            onOpenModel={openModel}
            onOpenCapabilities={openCapabilities}
            onClear={(trigger) => requestSessionChange({}, trigger)}
          />
        </TabsContent>
        <TabsContent value="agents" forceMount className="min-w-0 data-[state=inactive]:hidden">
          <AiAgentManagement
            active={activeTab === 'agents'}
            selectedId={selectedAgent}
            requestedSelection={requestedAgent}
            agents={agents}
            tools={tools}
            models={models}
            imageConfig={imageConfig}
            mcpConnections={mcpConnections}
            skills={skills}
            webSearchAvailable={webSearchAvailable}
            masterKeyAvailable={masterKeyAvailable}
            defaultSystemPrompt={defaultSystemPrompt}
            running={session.cannotReset}
            onSelect={onSelectAgent}
            onDirtyChange={setAgentDirty}
            onAgentsChange={updateAgents}
            onTryAgent={tryAgent}
            onOpenModel={openModel}
            onOpenCapabilities={openCapabilities}
          />
        </TabsContent>
        <TabsContent value="models" forceMount className="min-w-0 data-[state=inactive]:hidden">
          <AiModelManagement
            active={activeTab === 'models'}
            selectedId={selectedModel}
            requestedSelection={requestedModel}
            agents={agents}
            models={models}
            imageConfig={imageConfig}
            masterKeyAvailable={masterKeyAvailable}
            onSelect={onSelectModel}
            onDirtyChange={setModelDirty}
            onModelsChange={setModels}
            onImageConfigChange={setImageConfig}
            onRefreshAgents={refreshAgents}
            onOpenAgent={openAgent}
          />
        </TabsContent>
        <TabsContent value="capabilities" forceMount className="min-w-0 data-[state=inactive]:hidden">
          <AiCapabilityManagement
            active={activeTab === 'capabilities'}
            requestedSection={requestedCapability}
            agents={agents}
            mcpConnections={mcpConnections}
            skills={skills}
            webSearchAvailable={webSearchAvailable}
            masterKeyAvailable={masterKeyAvailable}
            onMcpConnectionsChange={setMcpConnections}
            onSkillsChange={setSkills}
            onRefreshAgents={refreshAgents}
            onDirtyChange={setCapabilityDirty}
            onOpenAgent={openAgent}
          />
        </TabsContent>
      </Tabs>

      <AlertDialog
        triggerRef={sessionTrigger}
        open={pendingSession !== null}
        onOpenChange={(open) => !open && setPendingSession(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingSession?.agent ? `切换到「${pendingSession.agent.name}」？` : '清空当前会话？'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {session.unsavedDrafts.length > 0
                ? '当前消息、待发送的内容和未保存的文章初稿将被清空。已入库的工作稿和图片可在文章与素材库中找到。'
                : '当前消息和待发送的内容将被清空。已入库的工作稿和图片可在文章与素材库中找到。'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={session.cannotReset}
              variant="destructive"
              onClick={() => pendingSession && changeSession(pendingSession)}
            >
              {pendingSession?.agent ? '切换并清空会话' : '确认清空'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        triggerRef={leaveTrigger}
        open={pendingLeave !== null}
        onOpenChange={(open) => {
          if (!open && !leaving) setPendingLeave(null)
        }}
      >
        <AlertDialogContent
          onEscapeKeyDown={(event) => {
            if (leaving) event.preventDefault()
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>离开 AI 工作台？</AlertDialogTitle>
            <AlertDialogDescription>{pendingLeave?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={leaving}>留在此页</AlertDialogCancel>
            <Button
              variant="destructive"
              pending={leaving}
              onClick={() => pendingLeave && void confirmLeave(pendingLeave)}
            >
              确认离开
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
