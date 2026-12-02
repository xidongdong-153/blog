import * as aiSchema from './ai'
import * as assetsSchema from './assets'
import * as authSchema from './auth'
import * as commentsSchema from './comments'
import * as linksSchema from './links'
import * as mcpAuthSchema from './mcp-auth'
import * as mcpPostSchema from './mcp-posts'
import * as postsSchema from './posts'
import * as presenceSchema from './presence'
import * as systemSchema from './system'
import * as visitorsSchema from './visitors'

export const schema = {
  ...aiSchema,
  ...assetsSchema,
  ...authSchema,
  ...commentsSchema,
  ...linksSchema,
  ...mcpAuthSchema,
  ...mcpPostSchema,
  ...postsSchema,
  ...presenceSchema,
  ...systemSchema,
  ...visitorsSchema,
}

export * from './ai'
export * from './assets'
export * from './auth'
export * from './comments'
export * from './links'
export * from './mcp-auth'
export * from './mcp-posts'
export * from './posts'
export * from './presence'
export * from './system'
export * from './visitors'
