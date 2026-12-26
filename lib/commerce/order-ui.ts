export const ORDER_TIMELINE_STAGES = [
  { status: "PLACED", label: "Placed" },
  { status: "ACCEPTED", label: "Confirmed" },
  { status: "PREPARING", label: "Preparing" },
  { status: "OUT_FOR_DELIVERY", label: "Out" },
  { status: "DELIVERED", label: "Delivered" },
] as const;

export const ACTIVE_ORDER_STATUSES = new Set([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
]);

export const TERMINAL_ORDER_STATUSES = new Set(["DELIVERED", "CANCELLED"]);

const STATUS_BADGE_LABELS: Record<string, string> = {
  PLACED: "Placed",
  ACCEPTED: "Confirmed",
  PREPARING: "Preparing",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

export function normalizeOrderStatus(status: string | null | undefined): string {
  return (status ?? "").trim().toUpperCase();
}

export function isActiveOrderStatus(status: string | null | undefined): boolean {
  return ACTIVE_ORDER_STATUSES.has(normalizeOrderStatus(status));
}

export function isTerminalOrderStatus(status: string | null | undefined): boolean {
  return TERMINAL_ORDER_STATUSES.has(normalizeOrderStatus(status));
}

export function getOrderTimelineState(status: string | null | undefined) {
  const normalizedStatus = normalizeOrderStatus(status);
  const isCancelled = normalizedStatus === "CANCELLED";
  const isDelivered = normalizedStatus === "DELIVERED";
  const activeIndex = isCancelled
    ? -1
    : ORDER_TIMELINE_STAGES.findIndex(
        (stage) => stage.status === normalizedStatus,
      );

  const badgeLabel =
    STATUS_BADGE_LABELS[normalizedStatus] ??
    (normalizedStatus ? normalizedStatus.replace(/_/g, " ") : "Unknown");

  return {
    normalizedStatus,
    activeIndex,
    isCancelled,
    isDelivered,
    badgeLabel,
    stages: ORDER_TIMELINE_STAGES,
  };
}

export type CartBodyPresentation =
  | "loading"
  | "error"
  | "items"
  | "active_order_only"
  | "empty_cart";

export function getCartEmptyPresentation(params: {
  itemCount: number;
  hasActiveOrder: boolean;
  cartLoading: boolean;
  cartError: string | null;
}): CartBodyPresentation {
  const { itemCount, hasActiveOrder, cartLoading, cartError } = params;
  if (cartLoading && itemCount === 0) return "loading";
  if (cartError && itemCount === 0) return "error";
  if (itemCount > 0) return "items";
  if (hasActiveOrder) return "active_order_only";
  return "empty_cart";
}
