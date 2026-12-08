export interface McpSnippet {
  id: string
  label: string
  code: string
}

/** Public MCP endpoint of this relay, derived from the page origin. */
export function mcpEndpoint(): string {
  return new URL('/mcp', window.location.origin).toString()
}

/**
 * Ready-to-paste client configuration for a bearer token.
 * Pass a placeholder such as `<API_KEY>` when no real token is shown.
 */
export function mcpSnippets(url: string, token: string): McpSnippet[] {
  const header = `Bearer ${token}`
  return [
    {
      id: 'claude-code',
      label: 'Claude Code',
      code: [
        'claude mcp add --transport http relay ' + url,
        `  --header "Authorization: ${header}"`,
      ].join(' \\\n'),
    },
    {
      id: 'codex',
      label: 'Codex',
      code: [
        '[mcp_servers.relay]',
        `url = "${url}"`,
        `http_headers = { Authorization = "${header}" }`,
      ].join('\n'),
    },
    {
      id: 'cursor',
      label: 'Cursor',
      code: JSON.stringify(
        { mcpServers: { relay: { url, headers: { Authorization: header } } } },
        null,
        2,
      ),
    },
    {
      id: 'generic',
      label: '通用 .mcp.json',
      code: JSON.stringify(
        { mcpServers: { relay: { type: 'http', url, headers: { Authorization: header } } } },
        null,
        2,
      ),
    },
  ]
}
