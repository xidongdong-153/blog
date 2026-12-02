import type { PostWritingAction } from './post-writing-assistance'
import { FileText, PenLine, Sparkles } from 'lucide-react'
import { useRef } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '../ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'

type PostAiAction = 'draft' | PostWritingAction

const ACTIONS = [
  { value: 'draft', label: '生成初稿', icon: Sparkles },
  { value: 'summary', label: '生成摘要', icon: FileText },
  { value: 'polish', label: '润色正文', icon: PenLine },
] as const

/** 桌面顶栏和移动次栏共用的写作菜单，打开时保留编辑器选区。 */
export function PostAiMenu({
  layout,
  disabled,
  onOpen,
  onSelect,
}: {
  layout: 'desktop' | 'mobile'
  disabled: boolean
  onOpen: () => void
  onSelect: (action: PostAiAction, trigger: HTMLButtonElement | null) => boolean
}) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const openedDialog = useRef(false)

  return (
    <DropdownMenu
      modal={false}
      onOpenChange={(open) => {
        if (open) {
          openedDialog.current = false
          onOpen()
        }
      }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              ref={triggerRef}
              variant="ghost"
              size={layout === 'desktop' ? 'sm' : 'icon-sm'}
              disabled={disabled}
              aria-label="AI 写作"
              className={cn(
                'text-muted-foreground hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground',
                layout === 'desktop' ? 'hidden h-8 gap-1.5 px-2 text-xs sm:inline-flex' : 'h-8 w-11',
              )}
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              {layout === 'desktop' && <span className="hidden xl:inline">AI</span>}
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent sideOffset={8}>AI 写作</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="end"
        sideOffset={6}
        className="min-w-40 border-hair"
        onCloseAutoFocus={(event) => {
          if (openedDialog.current) event.preventDefault()
        }}
      >
        {ACTIONS.map(({ value, label, icon: Icon }) => (
          <DropdownMenuItem
            key={value}
            onSelect={() => {
              openedDialog.current = onSelect(value, triggerRef.current)
            }}
          >
            <Icon aria-hidden="true" />
            {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
