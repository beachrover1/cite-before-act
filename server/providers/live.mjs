// Live web provider: Tavily over MCP, with the HTTPS API as fallback (or as the only transport when TAVILY_TRANSPORT=rest).
import { createTavilyRestProvider } from './tavily.mjs';
import { createTavilyMcpProvider } from './tavily-mcp.mjs';

export const tavilyTransport = () => (process.env.TAVILY_TRANSPORT === 'rest' ? 'rest' : 'mcp');

export function createLiveProvider() {
  const rest = createTavilyRestProvider();
  return tavilyTransport() === 'rest' ? rest : createTavilyMcpProvider({ fallback: rest });
}
