'use server'

import { headers } from 'next/headers'
import { decideMcpConsent } from '@/server/modules/auth/mcp-auth-ui'

export async function decideMcpConsentAction(oauthQuery: string, accept: boolean): Promise<string | null> {
  if (typeof oauthQuery !== 'string' || typeof accept !== 'boolean') return null
  return decideMcpConsent(await headers(), oauthQuery, accept)
}
