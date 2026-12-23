export function mapOrderPreviewRpcResult(data: unknown) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Order preview RPC returned an invalid result.");
  }
  const result = data as Record<string, unknown>;
  if (typeof result.confirmationId !== "string" || typeof result.expiresAt !== "string" || !Array.isArray(result.items)) {
    throw new Error("Order preview RPC returned an incomplete result.");
  }
  return result;
}
