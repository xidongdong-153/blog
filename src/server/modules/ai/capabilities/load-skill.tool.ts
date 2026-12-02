import type { AiSkillDto } from '@/lib/ai-capabilities'
import { dynamicTool } from 'ai'
import { loadSkillInputSchema } from '@/lib/ai-capability-tools'
import { AiAgentServiceError } from '@/server/modules/ai/shared/agents.errors'

export function createLoadSkillTool(skills: readonly AiSkillDto[]) {
  const byId = new Map(skills.map((skill) => [skill.id, skill]))
  return dynamicTool({
    title: '读取 Skill',
    description: '按任务相关性读取已授权的 Skill，用其正文帮助完成站长当前请求。',
    inputSchema: loadSkillInputSchema,
    execute(input, { abortSignal }) {
      abortSignal?.throwIfAborted()
      const { id } = loadSkillInputSchema.parse(input)
      const skill = byId.get(id)
      if (!skill) throw new AiAgentServiceError('AI_SKILL_UNAVAILABLE', '此 Agent 当前无法读取该 Skill。')
      return { name: skill.name, instructions: skill.instructions }
    },
  })
}
