import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpAuthContext } from "@/lib/mcp/auth";
import { registerMcpTools } from "@/lib/mcp/tools";

export function createMcpServer(context: McpAuthContext) {
  const server = new McpServer({ name: "twiggy-genie", version: "1.0.0" });
  registerMcpTools(server, context);
  return server;
}
