import { createAuthClient } from 'better-auth/react'
import { getServerPort } from './server-port'

export const authClient = createAuthClient({
  baseURL:
    process.env.NEXT_PUBLIC_BETTER_AUTH_URL ||
    (typeof window !== 'undefined'
      ? window.location.origin
      : `http://localhost:${getServerPort(process.env.NODE_ENV !== 'production')}`),
})

export const { signIn, signOut, useSession } = authClient
