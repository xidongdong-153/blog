import * as aiSchema from './ai'
import * as assetsSchema from './assets'
import * as authSchema from './auth'
import * as commentsSchema from './comments'
import * as linkPreviewsSchema from './link-previews'
import * as linksSchema from './links'
import * as mcpAuthSchema from './mcp-auth'
import * as mcpPostSchema from './mcp-posts'
import * as notesSchema from './notes'
import * as postsSchema from './posts'
import * as presenceSchema from './presence'
import * as projectsSchema from './projects'
import * as settingsSchema from './settings'
import * as systemSchema from './system'
import * as visitorsSchema from './visitors'

export const schema = {
  ...aiSchema,
  ...assetsSchema,
  ...authSchema,
  ...commentsSchema,
  ...linkPreviewsSchema,
  ...linksSchema,
  ...mcpAuthSchema,
  ...mcpPostSchema,
  ...notesSchema,
  ...postsSchema,
  ...presenceSchema,
  ...projectsSchema,
  ...settingsSchema,
  ...systemSchema,
  ...visitorsSchema,
}

export * from './ai'
export * from './assets'
export * from './auth'
export * from './comments'
export * from './link-previews'
export * from './links'
export * from './mcp-auth'
export * from './mcp-posts'
export * from './notes'
export * from './posts'
export * from './presence'
export * from './projects'
export * from './settings'
export * from './system'
export * from './visitors'
