export type CartReadItemRow = {
  id: string;
  dish_id: string;
  quantity: number;
};

export type CartReadDishRow = {
  id: string;
  name: string;
  restaurant_id: string;
  price: number | string;
  veg_type: string | null;
  rating: number | null;
};

export function buildCartResponse(
  cartId: string,
  cartItems: CartReadItemRow[],
  dishes: Map<string, CartReadDishRow>,
) {
  const items = cartItems.map((item) => {
    const dish = dishes.get(item.dish_id);
    const unitPrice = Number(dish?.price);
    if (!dish || !Number.isFinite(unitPrice) || unitPrice < 0 || !Number.isInteger(item.quantity) || item.quantity < 1) {
      throw new Error("Cart contains an invalid or unavailable item.");
    }
    return {
      cartItemId: item.id,
      dishId: dish.id,
      name: dish.name,
      restaurantId: dish.restaurant_id,
      quantity: item.quantity,
      unitPrice,
      itemTotal: unitPrice * item.quantity,
      vegType: dish.veg_type,
      rating: dish.rating,
    };
  });

  return {
    cartId,
    items,
    itemCount: items.reduce((total, item) => total + item.quantity, 0),
    subtotal: items.reduce((total, item) => total + item.itemTotal, 0),
  };
}
