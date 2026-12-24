export type ToolTraceItem = {
  callId: string;
  tool: string;
  status: "running" | "ok" | "blocked" | "error";
  summary: string;
  data?: Record<string, unknown>;
};

export type RestaurantCardData = {
  id: string;
  name: string;
  city: string | null;
  cuisine: string | null;
  rating: number | null;
  price_band: number | null;
  is_open: boolean;
};

export type DishCardData = {
  id: string;
  name: string;
  restaurant_id: string;
  price: number;
  veg_type: string | null;
  rating: number | null;
  jain_friendly: boolean;
  spice_level: number | null;
  prep_minutes: number | null;
  allergens?: string[];
};

export type CartItemData = {
  cartItemId: string;
  dishId: string;
  name: string;
  restaurantId: string;
  quantity: number;
  unitPrice: number;
  itemTotal: number;
  vegType: string | null;
  rating: number | null;
};

export type CartData = {
  cartId?: string;
  items: CartItemData[];
  itemCount: number;
  subtotal: number;
};

export type OrderPreviewItem = {
  dishId: string;
  dishName: string;
  quantity: number;
  unitPrice: number;
  itemTotal: number;
};

export type OrderPreviewData = {
  confirmationId: string;
  expiresAt: string;
  restaurant: string;
  items: OrderPreviewItem[];
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  deliveryAddress: string;
  city: string;
  distanceKm: number;
  prepMinutes: number;
  travelMinutes: number;
  etaMinutes: number;
};

export type ActiveOrderData = {
  id: string;
  status: string;
  total_amount: number;
  eta_minutes: number | null;
  created_at: string;
  restaurants?: { id: string; name: string } | null;
  order_items?: Array<{
    id: string;
    dish_id: string;
    dish_name: string;
    unit_price: number;
    quantity: number;
  }>;
};

export type ChatUiMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  traces?: ToolTraceItem[];
  restaurants?: RestaurantCardData[];
  dishes?: DishCardData[];
  preview?: OrderPreviewData;
  isStreaming?: boolean;
  isError?: boolean;
};

export type UserProfileSummary = {
  fullName: string | null;
  email: string;
  diet: string;
  allergens: string[];
  city: string | null;
  budget: number | null;
  hasAddress: boolean;
};
