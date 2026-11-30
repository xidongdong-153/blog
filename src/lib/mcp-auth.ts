export type McpScope = 'posts:read' | 'posts:write' | 'posts:publish' | 'posts:delete' | 'offline_access'

export interface McpAuthorization {
  clientId: string
  clientName: string
  redirectUris: string[]
  scopes: McpScope[]
  createdAt: string
  updatedAt: string
}

export interface McpLoginProviders {
  github: boolean
  google: boolean
}

export type McpInteraction =
  | { status: 'invalid' }
  | {
      status: 'signed-out' | 'forbidden' | 'owner'
      oauthQuery: string
      clientId: string
      clientName: string
      redirectUri: string
      scopes: McpScope[]
      providers: McpLoginProviders
      email: string | null
    }
