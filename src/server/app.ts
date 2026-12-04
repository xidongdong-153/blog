import { Hono } from 'hono'
import { siteAiAgentRegistry } from './ai-agents'
import { adminRoute } from './modules/admin/admin.route'
import { createAgentsRoute } from './modules/ai/agents/agents.route'
import { aiCapabilitiesRoute } from './modules/ai/capabilities/capabilities.route'
import { imagesRoute } from './modules/ai/images/images.route'
import { summaryConfigRoute } from './modules/ai/text-model/summary-config.route'
import { assetsRoute, publicAiAssetsRoute } from './modules/assets/assets.route'
import { authConfigRoute } from './modules/auth/auth-config.route'
import { authRoute } from './modules/auth/auth.route'
import { adminCommentsRoute } from './modules/comments/comments.admin.route'
import { commentsRoute } from './modules/comments/comments.route'
import { adminLinksRoute } from './modules/links/links.admin.route'
import { linksRoute } from './modules/links/links.route'
import { mcpRoute } from './modules/mcp/mcp.route'
import { adminMonitorRoute } from './modules/monitor/monitor.admin.route'
import { adminNotesRoute } from './modules/notes/notes.admin.route'
import { adminSummariesRoute } from './modules/posts/posts-summaries.admin.route'
import { postsRoute } from './modules/posts/posts.route'
import { presenceRoute } from './modules/presence/presence.route'
import { adminProjectsRoute } from './modules/projects/projects.admin.route'
import { adminSettingsRoute } from './modules/settings/settings.admin.route'
import { adminSystemLogRoute } from './modules/system/system-log.admin.route'
import { systemRoute } from './modules/system/system.route'
import { adminUsersRoute } from './modules/users/users.admin.route'
import { visitorsRoute } from './modules/visitors/visitors.route'
import { jsonFailure, requestIdMiddleware } from './shared/http'

export function createApp() {
  return new Hono()
    .basePath('/api')
    .use('*', requestIdMiddleware())
    .onError((error, c) => {
      console.error('[API] 未捕获异常:', error instanceof Error ? error.name : typeof error)
      return jsonFailure(c, '服务器内部错误', 500)
    })
    .route('/system', systemRoute)
    .route('/admin/posts', postsRoute)
    .route('/admin/notes', adminNotesRoute)
    .route('/admin/projects', adminProjectsRoute)
    .route('/admin/settings', adminSettingsRoute)
    .route('/admin/users', adminUsersRoute)
    .route('/admin/summaries', adminSummariesRoute)
    .route('/admin/monitor', adminMonitorRoute)
    .route('/admin/logs', adminSystemLogRoute)
    .route('/admin/links', adminLinksRoute)
    .route('/admin/comments', adminCommentsRoute)
    .route('/admin', adminRoute)
    .route('/presence', presenceRoute)
    .route('/links', linksRoute)
    .route('/mcp', mcpRoute)
    .route('/visitors', visitorsRoute)
    .route('/config', authConfigRoute)
    .route('/comments', commentsRoute)
    .route('/auth', authRoute)
    .route('/ai', summaryConfigRoute)
    .route('/ai/assets', assetsRoute)
    .route('/ai/images/assets', assetsRoute)
    .route('/ai/images', imagesRoute)
    .route('/media/ai', publicAiAssetsRoute)
    .route('/ai', aiCapabilitiesRoute)
    .route('/ai', createAgentsRoute(siteAiAgentRegistry))
}

export const app = createApp()
export type AppType = typeof app
