export const ALLOWED_AUTONOMOUS_MCP_TOOLS = new Set([
  "search_restaurants",
  "get_menu",
  "view_cart",
  "add_to_cart",
  "preview_order",
  "track_order",
  "cancel_order",
]);

export const BLOCKED_AUTONOMOUS_MCP_TOOLS = new Set(["place_order"]);

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ToolPolicyError extends Error {
  readonly status: number;

  constructor(message: string, status: number = 403) {
    super(message);
    this.name = "ToolPolicyError";
    this.status = status;
  }
}

export function isAutonomousToolAllowed(toolName: string): boolean {
  if (BLOCKED_AUTONOMOUS_MCP_TOOLS.has(toolName)) {
    return false;
  }
  return ALLOWED_AUTONOMOUS_MCP_TOOLS.has(toolName);
}

export function filterAutonomousTools<T extends { name: string }>(
  tools: readonly T[],
): T[] {
  return tools.filter((tool) => isAutonomousToolAllowed(tool.name));
}

export function assertToolCallAllowed(toolName: string): void {
  if (BLOCKED_AUTONOMOUS_MCP_TOOLS.has(toolName)) {
    throw new ToolPolicyError(
      "Order placement requires explicit user confirmation and cannot be executed autonomously.",
      403,
    );
  }
  if (!ALLOWED_AUTONOMOUS_MCP_TOOLS.has(toolName)) {
    throw new ToolPolicyError(`Tool "${toolName}" is not permitted.`, 403);
  }
}

export function validateConfirmationId(confirmationId: unknown): string {
  if (typeof confirmationId !== "string" || !UUID_REGEX.test(confirmationId.trim())) {
    throw new ToolPolicyError("A valid preview confirmation ID is required.", 400);
  }
  return confirmationId.trim();
}
