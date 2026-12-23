const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INVALID_CONFIRMATION_MESSAGE = "Confirmation is invalid, expired, already used, or the cart or preview has changed.";

export function isUuid(value) {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function hasEmptyCart(cart) {
  return Boolean(cart) && Array.isArray(cart.items) && cart.items.length === 0 && cart.itemCount === 0;
}

export function isTestCreatedItem(addResult, baselineItemIds) {
  const item = addResult?.item;
  return addResult?.created === true &&
    typeof addResult.cartId === "string" &&
    isUuid(addResult.cartId) &&
    typeof item?.id === "string" &&
    isUuid(item.id) &&
    !baselineItemIds.has(item.id) &&
    typeof item.dish_id === "string" &&
    Number.isInteger(item.quantity) &&
    typeof item.updated_at === "string";
}

export function makeTestItemSnapshot(addResult) {
  if (!isTestCreatedItem(addResult, new Set())) return null;
  return {
    id: addResult.item.id,
    cartId: addResult.cartId,
    dishId: addResult.item.dish_id,
    quantity: addResult.item.quantity,
    updatedAt: addResult.item.updated_at,
  };
}

export function getSafeRemovalArgs(currentItem, snapshot) {
  if (!snapshot ||
      currentItem?.id !== snapshot.id ||
      currentItem?.cart_id !== snapshot.cartId ||
      currentItem?.dish_id !== snapshot.dishId ||
      currentItem?.quantity !== snapshot.quantity ||
      currentItem?.updated_at !== snapshot.updatedAt) return null;
  return {
    p_cart_item_id: snapshot.id,
    p_expected_updated_at: snapshot.updatedAt,
  };
}

export function isExpectedConfirmationRejection(result) {
  return result?.isError !== true &&
    result?.structuredContent?.success === false &&
    result.structuredContent.message === INVALID_CONFIRMATION_MESSAGE &&
    !result.structuredContent.orderId;
}

export function isSuccessfulOrder(result) {
  return result?.isError !== true &&
    result?.structuredContent?.success === true &&
    isUuid(result.structuredContent.orderId);
}

export function isOrderNotFound(result) {
  return result?.isError !== true &&
    result?.structuredContent?.success === false &&
    result.structuredContent.message === "Order not found.";
}

export function isOrderHiddenFromUser(result) {
  return result?.isError !== true &&
    result?.structuredContent?.found === false &&
    result.structuredContent.order === null;
}

export function sanitizeAuditText(value, secrets = []) {
  let text = String(value ?? "request failed");
  for (const secret of secrets) {
    if (typeof secret === "string" && secret.length > 0) text = text.replaceAll(secret, "[redacted]");
  }
  return text
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/https?:\/\/[^\s)]+/gi, "[url]")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "[private-id]")
    .slice(0, 280);
}
