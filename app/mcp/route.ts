import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { authenticateMcpRequest, McpAuthenticationError } from "@/lib/mcp/auth";
import { createMcpServer } from "@/lib/mcp/server";

async function handle(request: Request): Promise<Response> {
  let context;
  try {
    context = await authenticateMcpRequest(request);
  } catch (error) {
    if (error instanceof McpAuthenticationError) {
      return Response.json({ error: "unauthorized", message: error.message }, { status: 401, headers: { "WWW-Authenticate": "Bearer" } });
    }
    console.error("MCP authentication configuration error.");
    return Response.json({ error: "server_error", message: "MCP authentication is unavailable." }, { status: 500 });
  }

  const server = createMcpServer(context);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } catch {
    await transport.close().catch(() => undefined);
    await server.close().catch(() => undefined);
    return Response.json({ jsonrpc: "2.0", error: { code: -32603, message: "MCP request could not be processed." }, id: null }, { status: 500 });
  }
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
