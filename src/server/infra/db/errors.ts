const UNIQUE_CONSTRAINT_PATTERN = /unique constraint|SQLITE_CONSTRAINT_UNIQUE/i
const DATABASE_BUSY_PATTERN = /SQLITE_BUSY|TRANSACTION_ACTIVE|SQLITE_LOCKED/i

export function collectErrorText(error: unknown, depth = 0): string {
  if (!error || depth > 3) return ''
  if (typeof error === 'string') return error
  if (typeof error !== 'object') return ''

  const parts: string[] = []
  const record = error as { message?: unknown; code?: unknown; cause?: unknown }
  if (typeof record.message === 'string' && record.message) {
    parts.push(record.message)
  }
  if (typeof record.code === 'string' || typeof record.code === 'number') {
    parts.push(String(record.code))
  }
  if (record.cause !== undefined) {
    const causeText = collectErrorText(record.cause, depth + 1)
    if (causeText) parts.push(causeText)
  }
  return parts.join(' ')
}

export function isUniqueConstraintError(error: unknown): boolean {
  return UNIQUE_CONSTRAINT_PATTERN.test(collectErrorText(error))
}

export function isDatabaseBusyError(error: unknown): boolean {
  return DATABASE_BUSY_PATTERN.test(collectErrorText(error))
}
