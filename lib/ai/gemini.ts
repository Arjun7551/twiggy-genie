import { GoogleGenAI, type FunctionDeclaration, type Schema } from "@google/genai";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

// Verified free-tier-eligible Gemini Developer API models with function calling.
export const FREE_TIER_GEMINI_MODELS = new Set([
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
]);

const ALLOWED_AUTONOMOUS_TOOLS = new Set([
  "search_restaurants",
  "get_menu",
  "view_cart",
  "add_to_cart",
  "preview_order",
  "track_order",
  "cancel_order",
]);

export class GeminiConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GeminiConfigError";
  }
}

export function resolveGeminiConfig(
  env: Record<string, string | undefined> = process.env,
): { apiKey: string; model: string } {
  if (env.GOOGLE_GENAI_USE_VERTEXAI?.toLowerCase() === "true") {
    throw new GeminiConfigError(
      "Vertex AI is disabled; use the Gemini Developer API free tier with GEMINI_API_KEY.",
    );
  }

  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiConfigError(
      "GEMINI_API_KEY is not configured on the server.",
    );
  }

  const requestedModel = env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  if (!FREE_TIER_GEMINI_MODELS.has(requestedModel)) {
    throw new GeminiConfigError(
      `Model "${requestedModel}" is not in the verified free-tier allowlist.`,
    );
  }

  return { apiKey, model: requestedModel };
}

export function createGeminiClient(
  env: Record<string, string | undefined> = process.env,
): { ai: GoogleGenAI; model: string } {
  const { apiKey, model } = resolveGeminiConfig(env);
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 20_000,
    },
  });
  return { ai, model };
}

export type McpToolDescriptor = {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
};

export function toGeminiFunctionDeclarations(
  tools: readonly McpToolDescriptor[],
): FunctionDeclaration[] {
  return tools
    .filter((tool) => ALLOWED_AUTONOMOUS_TOOLS.has(tool.name))
    .map((tool) => ({
      name: tool.name,
      description: tool.description ?? "",
      parametersJsonSchema: sanitizeJsonSchema(tool.inputSchema),
    }));
}

function sanitizeJsonSchema(
  schema: Record<string, unknown> | undefined,
): Schema | Record<string, unknown> {
  if (!schema || typeof schema !== "object") {
    return { type: "object", properties: {} };
  }
  const { $schema: _ignored, ...rest } = schema;
  void _ignored;
  return rest;
}
