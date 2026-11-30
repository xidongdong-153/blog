'use server'

import { revalidatePath } from 'next/cache'
import { headers } from 'next/headers'
import { revokeMcpAuthorization } from '@/server/modules/auth/mcp-auth-ui'

export async function revokeMcpAuthorizationAction(clientId: string): Promise<boolean> {
  if (typeof clientId !== 'string' || !clientId) return false
  const revoked = await revokeMcpAuthorization(await headers(), clientId)
  if (revoked) revalidatePath('/admin/mcp')
  return revoked
}
