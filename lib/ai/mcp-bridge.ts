import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const ALLOWED_AUTONOMOUS_TOOLS = new Set([
  "search_restaurants",
  "get_menu",
  "view_cart",
  "add_to_cart",
  "preview_order",
  "track_order",
  "cancel_order",
]);

export class McpBridgeError extends Error {
  readonly status: number;

  constructor(message: string, status: number = 502) {
    super(message);
    this.name = "McpBridgeError";
    this.status = status;
  }
}

export type McpToolDescriptor = {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
};

export type McpToolCallResult = {
  content: unknown;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

export type McpClientLike = {
  connect(transport: unknown): Promise<void>;
  listTools(): Promise<{ tools: McpToolDescriptor[] }>;
  callTool(params: {
    name: string;
    arguments?: Record<string, unknown>;
  }): Promise<McpToolCallResult>;
  close(): Promise<void>;
};

export type McpBridgeOptions = {
  mcpUrl: string;
  accessToken: string;
  createClient?: () => McpClientLike;
  createTransport?: (url: URL, accessToken: string) => unknown;
};

export type McpBridgeSession = {
  listAllowedTools(): Promise<McpToolDescriptor[]>;
  callTool(
    name: string,
    args?: Record<string, unknown>,
  ): Promise<McpToolCallResult>;
  close(): Promise<void>;
};

function defaultCreateTransport(url: URL, accessToken: string) {
  return new StreamableHTTPClientTransport(url, {
    requestInit: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

function defaultCreateClient(): McpClientLike {
  return new Client({ name: "twiggy-genie-web", version: "1.0.0" }) as unknown as McpClientLike;
}

export async function openMcpBridge(
  options: McpBridgeOptions,
): Promise<McpBridgeSession> {
  const token = options.accessToken?.trim();
  if (!token) {
    throw new McpBridgeError("A valid user access token is required.", 401);
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(options.mcpUrl);
  } catch {
    throw new McpBridgeError("Invalid MCP endpoint URL.", 500);
  }

  const client = (options.createClient ?? defaultCreateClient)();
  const transport = (options.createTransport ?? defaultCreateTransport)(
    parsedUrl,
    token,
  );

  try {
    await client.connect(transport);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const status = /401|unauthorized/i.test(message) ? 401 : 502;
    throw new McpBridgeError(
      status === 401
        ? "MCP authentication failed. Please log in again."
        : "Could not connect to the Twiggy Genie MCP server.",
      status,
    );
  }

  return {
    async listAllowedTools() {
      try {
        const response = await client.listTools();
        return (response.tools ?? []).filter((tool) =>
          ALLOWED_AUTONOMOUS_TOOLS.has(tool.name),
        );
      } catch {
        throw new McpBridgeError("Failed to load available MCP tools.", 502);
      }
    },

    async callTool(name: string, args: Record<string, unknown> = {}) {
      if (name === "place_order") {
        throw new McpBridgeError(
          "Order placement requires explicit user confirmation and cannot be executed autonomously.",
          403,
        );
      }
      if (!ALLOWED_AUTONOMOUS_TOOLS.has(name)) {
        throw new McpBridgeError(`Tool "${name}" is not permitted.`, 403);
      }
      try {
        return await client.callTool({ name, arguments: args });
      } catch (error) {
        if (error instanceof McpBridgeError) throw error;
        throw new McpBridgeError(`MCP tool "${name}" failed to execute.`, 502);
      }
    },

    async close() {
      await client.close().catch(() => undefined);
    },
  };
}
