export function isSiteAdmin(target?: string | null | { email?: string | null; emailVerified?: boolean }): boolean {
  if (!target) return false

  let email: string | null | undefined
  if (typeof target === 'string') {
    email = target
  } else {
    if (target.emailVerified !== true) return false
    email = target.email
  }

  if (!email) return false
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase()
  return Boolean(adminEmail && email.trim().toLowerCase() === adminEmail)
}
