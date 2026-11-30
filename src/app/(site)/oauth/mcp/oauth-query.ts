export type McpOAuthSearchParams = Record<string, string | string[] | undefined>

export function toMcpOAuthQuery(params: McpOAuthSearchParams) {
  const query = new URLSearchParams()
  for (const [name, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      for (const item of value) query.append(name, item)
    } else if (value !== undefined) {
      query.append(name, value)
    }
  }
  return query.toString()
}
