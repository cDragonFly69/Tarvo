const PROVIDER_DOMAINS: Record<string, string> = {
  claude: 'api.anthropic.com',
  'claude-agent-teams': 'api.anthropic.com',
  codex: 'api.openai.com',
  antigravity: 'daily-cloudcode-pa.googleapis.com',
  grok: 'x.ai',
  cursor: 'api.cursor.com',
  deepseek: 'api.deepseek.com',
  dsh: 'api.deepseek.com'
}

export function providerTrafficDomain(agent: string): string {
  return PROVIDER_DOMAINS[agent.trim().toLowerCase()] ?? 'api.github.com'
}
