import { z } from "zod";

export const searchRestaurantsInput = {
  city: z.string().trim().min(1).max(100).optional(),
  cuisine: z.string().trim().min(1).max(100).optional(),
  search: z.string().trim().min(1).max(100).optional(),
  vegType: z.enum(["veg", "egg", "nonveg"]).optional(),
  maxDishPrice: z.number().finite().nonnegative().optional(),
  minRating: z.number().min(0).max(5).optional(),
  maxPriceBand: z.number().int().min(1).max(4).optional(),
  openOnly: z.boolean().optional(),
};
export const searchRestaurantsOutput = z.object({
  restaurants: z.array(z.object({ id: z.string(), name: z.string(), city: z.string().nullable(), cuisine: z.string().nullable(), rating: z.number().nullable(), price_band: z.number().nullable(), is_open: z.boolean() })),
  count: z.number().int().nonnegative(),
});

export const getMenuInput = {
  restaurantId: z.string().trim().min(1).max(80),
  search: z.string().trim().min(1).max(100).optional(),
  maxPrice: z.number().finite().nonnegative().optional(),
  maxSpiceLevel: z.number().int().min(0).max(5).optional(),
  minRating: z.number().min(0).max(5).optional(),
  vegType: z.enum(["veg", "egg", "nonveg"]).optional(),
  jainFriendly: z.boolean().optional(),
};
export const getMenuOutput = z.object({ restaurant: z.record(z.string(), z.unknown()).nullable(), dishes: z.array(z.record(z.string(), z.unknown())), count: z.number().int().nonnegative() });

export const addToCartInput = { dishId: z.string().trim().min(1).max(80), quantity: z.number().int().min(1).max(20).default(1) };
export const addToCartOutput = z.object({ message: z.string(), cartId: z.string().uuid(), created: z.boolean(), restaurant: z.string(), item: z.record(z.string(), z.unknown()) });
export const viewCartInput = {};
export const viewCartOutput = z.object({ cartId: z.string().uuid().nullable(), items: z.array(z.record(z.string(), z.unknown())), itemCount: z.number().int().nonnegative(), subtotal: z.number().nonnegative() });

export const previewOrderInput = {};
export const previewOrderOutput = z.object({ message: z.string(), confirmationId: z.string().uuid(), expiresAt: z.string(), restaurant: z.string(), items: z.array(z.record(z.string(), z.unknown())), subtotal: z.number(), deliveryFee: z.number(), totalAmount: z.number(), deliveryAddress: z.string(), city: z.string(), distanceKm: z.number(), prepMinutes: z.number(), travelMinutes: z.number(), etaMinutes: z.number() });
export const placeOrderInput = { confirmationId: z.string().uuid(), highValueConfirmationId: z.string().uuid().nullable().optional().default(null) };
export const placeOrderOutput = z.object({ success: z.boolean(), message: z.string(), orderId: z.string().uuid().optional(), status: z.string().optional(), totalAmount: z.number().nonnegative().optional() });
export const trackOrderInput = { orderId: z.string().uuid() };
export const trackOrderOutput = z.object({ found: z.boolean(), order: z.record(z.string(), z.unknown()).nullable() });
export const cancelOrderInput = { orderId: z.string().uuid(), reason: z.string().trim().max(500).optional() };
export const cancelOrderOutput = z.object({ success: z.boolean(), message: z.string(), orderId: z.string().uuid().optional(), status: z.string().optional() });
