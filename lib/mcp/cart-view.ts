import { collectCartRows as collectCommerceCartRows } from "../commerce/cart-pagination";

export type CartDish = {
  id: string;
  name: string;
  price: number | string;
  restaurant_id: string;
  veg_type: string | null;
  rating: number | null;
};

export type CartRow = {
  id: string;
  dish_id: string;
  quantity: number;
  dishes: CartDish | CartDish[] | null;
};

export const collectCartRows = collectCommerceCartRows<CartRow>;

export function buildCartView(cartId: string, rows: CartRow[]) {
  const items = rows.map((row) => {
    const dish = Array.isArray(row.dishes) ? row.dishes[0] : row.dishes;
    const unitPrice = Number(dish?.price);
    if (!dish || !Number.isFinite(unitPrice) || unitPrice < 0 || !Number.isInteger(row.quantity) || row.quantity < 1) {
      throw new Error("Cart contains an invalid or unavailable item.");
    }
    return {
      cartItemId: row.id,
      dishId: row.dish_id,
      quantity: row.quantity,
      dish,
      unitPrice,
      itemTotal: unitPrice * row.quantity,
    };
  });

  return {
    cartId,
    items,
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    subtotal: items.reduce((sum, item) => sum + item.itemTotal, 0),
  };
}
