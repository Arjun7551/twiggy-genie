export function isTestCreatedItem(addResult, baselineItemIds) {
  const item = addResult?.item;
  return addResult?.created === true &&
    typeof addResult.cartId === "string" &&
    typeof item?.id === "string" &&
    !baselineItemIds.has(item.id) &&
    typeof item.updated_at === "string";
}

export function isUnmodifiedTestItem(currentItem, testItem) {
  return currentItem?.id === testItem.id &&
    currentItem?.cart_id === testItem.cartId &&
    currentItem?.dish_id === testItem.dishId &&
    currentItem?.quantity === testItem.quantity &&
    currentItem?.updated_at === testItem.updatedAt;
}

export function getSafeRemovalArgs(currentItem, testItem) {
  if (!isUnmodifiedTestItem(currentItem, testItem)) return null;
  return {
    p_cart_item_id: testItem.id,
    p_expected_updated_at: testItem.updatedAt,
  };
}
