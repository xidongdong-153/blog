'use client'

import { format, isValid, parseISO } from 'date-fns'
import { CalendarDays } from 'lucide-react'
import { useState } from 'react'
import { zhCN } from 'react-day-picker/locale'
import { formatDate } from '@/lib/date'
import { Button } from './button'
import { Calendar } from './calendar'
import { Popover, PopoverContent, PopoverTrigger } from './popover'

export function DatePicker({
  id,
  value,
  onValueChange,
  disabled,
  required = false,
}: {
  id: string
  value: string
  onValueChange: (value: string) => void
  disabled?: boolean
  required?: boolean
}) {
  const [open, setOpen] = useState(false)
  const parsed = value ? parseISO(value) : undefined
  const selected = parsed && isValid(parsed) ? parsed : undefined
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          variant="ghost"
          disabled={disabled}
          aria-describedby={`${id}-value`}
          className="h-10 w-full justify-between border border-hair bg-muted/45 font-normal hover:bg-muted/65 focus:border-primary/45 focus:bg-card/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:ring-0 focus-visible:ring-offset-0"
        >
          <span id={`${id}-value`} className={`tabular-nums ${value ? '' : 'text-muted-foreground'}`}>
            {value ? formatDate(value) : '选择日期'}
          </span>
          <CalendarDays className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0" collisionPadding={8}>
        <Calendar
          mode="single"
          locale={zhCN}
          selected={selected}
          defaultMonth={selected}
          autoFocus
          onSelect={(date) => {
            if (!date && required) return
            onValueChange(date ? format(date, 'yyyy-MM-dd') : '')
            setOpen(false)
          }}
        />
        <div className="flex items-center justify-between gap-2 border-t border-hair p-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onValueChange(format(new Date(), 'yyyy-MM-dd'))
              setOpen(false)
            }}
          >
            今天
          </Button>
          {!required && (
            <Button
              variant="ghost"
              size="sm"
              disabled={!value}
              onClick={() => {
                onValueChange('')
                setOpen(false)
              }}
            >
              清除
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
