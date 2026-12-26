"use client";

import { useState } from "react";
import { getOrderTimelineState } from "@/lib/commerce/order-ui";
import { requiresHighValueConfirmation } from "@/lib/commerce/high-value-confirmation";
import {
  CheckCircleIcon,
  ClockIcon,
  FlameIcon,
  MapPinIcon,
  PlusIcon,
  RefreshIcon,
  StarIcon,
} from "./icons";
import { MirchiJin } from "./mirchi-jin";
import type {
  ActiveOrderData,
  DishCardData,
  OrderPreviewData,
  RestaurantCardData,
} from "./types";

function VegIndicator({ vegType }: { vegType: string | null }) {
  const normalized = (vegType || "").toLowerCase();
  const color =
    normalized === "veg"
      ? "border-forest text-forest"
      : normalized === "egg"
        ? "border-saffron text-saffron"
        : "border-terracotta text-terracotta";
  const dot =
    normalized === "veg"
      ? "bg-forest"
      : normalized === "egg"
        ? "bg-saffron"
        : "bg-terracotta";
  const label =
    normalized === "veg"
      ? "Vegetarian"
      : normalized === "egg"
        ? "Eggetarian"
        : "Non-vegetarian";

  return (
    <span
      title={label}
      aria-label={label}
      className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border ${color}`}
    >
      <span className={`h-2 w-2 rounded-full ${dot}`} />
    </span>
  );
}

export function RestaurantCard({
  restaurant,
  onSelect,
}: {
  restaurant: RestaurantCardData;
  onSelect?: (restaurant: RestaurantCardData) => void;
}) {
  return (
    <div className="genie-enter group relative overflow-hidden rounded-2xl border border-forest/15 bg-surface p-3.5 shadow-sm transition-all hover:-translate-y-0.5 hover:border-terracotta/50 hover:shadow-md">
      <div
        className={`absolute inset-y-0 left-0 w-1.5 ${
          restaurant.is_open ? "bg-terracotta" : "bg-forest/25"
        }`}
        aria-hidden="true"
      />
      <div className="pl-2.5">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-display text-base font-bold leading-snug text-forest">
            {restaurant.name}
          </h3>
          {restaurant.rating !== null && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-saffron/25 px-2 py-0.5 font-mono text-xs font-bold text-forest">
              <StarIcon size={11} className="text-saffron" />
              {restaurant.rating.toFixed(1)}
            </span>
          )}
        </div>

        <p className="mt-1 flex items-center gap-1 text-xs text-forest/75">
          <MapPinIcon size={12} className="shrink-0 text-terracotta" />
          <span>
            {[restaurant.cuisine, restaurant.city]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </p>
        <p className="mt-1 text-[11px] font-medium text-forest/60">View menu for prices</p>

        <div className="mt-3 flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              restaurant.is_open
                ? "bg-sage text-forest"
                : "bg-terracotta/15 text-terracotta"
            }`}
          >
            <ClockIcon size={11} />
            {restaurant.is_open ? "Open now" : "Closed"}
          </span>

          {onSelect && restaurant.is_open && (
            <button
              type="button"
              onClick={() => onSelect(restaurant)}
              className="rounded-xl bg-saffron px-3 py-1.5 text-xs font-bold text-forest shadow-sm transition-transform hover:brightness-95 active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-forest"
            >
              View menu
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function DishCard({
  dish,
  onAdd,
  adding,
  disabled,
}: {
  dish: DishCardData;
  onAdd?: (dish: DishCardData) => void;
  adding?: boolean;
  disabled?: boolean;
}) {
  return (
    <div className="genie-enter flex flex-col justify-between rounded-2xl border border-forest/15 bg-surface p-3.5 shadow-sm transition-all hover:border-saffron">
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <VegIndicator vegType={dish.veg_type} />
            <h4 className="text-sm font-bold leading-snug text-forest">
              {dish.name}
            </h4>
          </div>
          <span className="shrink-0 font-mono text-sm font-bold text-forest">
            ₹{dish.price}
          </span>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
          {dish.jain_friendly && (
            <span className="rounded-full bg-sage px-2 py-0.5 font-semibold text-forest">
              Jain
            </span>
          )}
          {dish.spice_level !== null && dish.spice_level >= 3 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-terracotta/15 px-2 py-0.5 font-semibold text-terracotta">
              <FlameIcon size={11} />
              Spice {dish.spice_level}/5
            </span>
          )}
          {dish.prep_minutes !== null && (
            <span className="inline-flex items-center gap-1 rounded-full bg-ivory px-2 py-0.5 font-mono text-forest/80">
              <ClockIcon size={11} />
              {dish.prep_minutes}m
            </span>
          )}
          {dish.allergens && dish.allergens.length > 0 && (
            <span className="rounded-full border border-terracotta/40 bg-terracotta/10 px-2 py-0.5 font-semibold text-terracotta">
              Allergens: {dish.allergens.join(", ")}
            </span>
          )}
        </div>
      </div>

      {onAdd && (
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            disabled={disabled || adding}
            onClick={() => onAdd(dish)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-saffron px-3.5 py-1.5 text-xs font-bold text-forest shadow-sm transition-transform hover:brightness-95 active:scale-[0.97] disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-forest"
          >
            <PlusIcon size={12} />
            <span>{adding ? "Adding..." : "Add to Cart"}</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function OrderPreviewCard({
  preview,
  onConfirm,
  onDismiss,
  placing,
  error,
}: {
  preview: OrderPreviewData;
  onConfirm: (confirmationId: string, highValueConfirmationId: string | null) => void;
  onDismiss?: () => void;
  placing: boolean;
  error?: string | null;
}) {
  const requiresHighValueAck = requiresHighValueConfirmation(Number(preview.totalAmount));
  const [acknowledgedConfirmationId, setAcknowledgedConfirmationId] = useState<string | null>(null);
  const highValueAck = acknowledgedConfirmationId === preview.confirmationId;

  return (
    <div className="genie-enter overflow-hidden rounded-2xl border border-terracotta/40 bg-surface shadow-md">
      <div className="flex items-center justify-between bg-gradient-to-r from-terracotta to-saffron px-4 py-3 text-surface">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-surface/90">
            Order Preview · Confirmation Required
          </p>
          <h3 className="font-display text-base font-bold">
            {preview.restaurant}
          </h3>
        </div>
        <span className="rounded-full bg-surface/20 px-2.5 py-1 font-mono text-xs font-bold">
          ~{preview.etaMinutes} min
        </span>
      </div>

      <div className="space-y-3 p-4 text-xs text-forest">
        <ul className="space-y-1.5 border-b border-dashed border-forest/15 pb-3">
          {preview.items.map((item) => (
            <li
              key={item.dishId}
              className="flex items-center justify-between gap-2"
            >
              <span>
                <span className="font-mono font-bold">{item.quantity}×</span>{" "}
                {item.dishName}
              </span>
              <span className="font-mono font-semibold">₹{item.itemTotal}</span>
            </li>
          ))}
        </ul>

        <div className="space-y-1">
          <div className="flex justify-between text-forest/75">
            <span>Subtotal</span>
            <span className="font-mono">₹{preview.subtotal}</span>
          </div>
          <div className="flex justify-between text-forest/75">
            <span>Delivery ({preview.distanceKm} km)</span>
            <span className="font-mono">
              {preview.deliveryFee === 0 ? "Free" : `₹${preview.deliveryFee}`}
            </span>
          </div>
          <div className="flex items-center justify-between rounded-xl bg-sage px-3 py-2 font-bold text-forest">
            <span>Total</span>
            <span className="font-mono text-sm">₹{preview.totalAmount}</span>
          </div>
        </div>

        <p className="flex items-start gap-1.5 text-[11px] text-forest/75">
          <MapPinIcon size={13} className="mt-0.5 shrink-0 text-terracotta" />
          <span>
            {preview.deliveryAddress}, {preview.city}
          </span>
        </p>

        <p className="font-mono text-[10px] text-forest/60">
          Preview expires at{" "}
          {new Date(preview.expiresAt).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </p>

        {requiresHighValueAck && (
          <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-terracotta bg-terracotta/10 p-2.5 text-[11px] font-medium text-forest">
            <input
              type="checkbox"
              checked={highValueAck}
              onChange={(e) => setAcknowledgedConfirmationId(e.target.checked ? preview.confirmationId : null)}
              className="mt-0.5 h-4 w-4 accent-terracotta"
            />
            <span>
              This order exceeds ₹2,000 (₹{preview.totalAmount}). Check here to
              explicitly confirm this high-value order.
            </span>
          </label>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-terracotta/40 bg-terracotta/10 px-3 py-2 text-[11px] font-medium text-terracotta"
          >
            {error}
          </p>
        )}

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            disabled={placing || (requiresHighValueAck && !highValueAck)}
            onClick={() => onConfirm(preview.confirmationId, highValueAck ? preview.confirmationId : null)}
            className="flex-1 rounded-xl bg-saffron py-2.5 text-xs font-bold text-forest shadow-sm transition-transform hover:brightness-95 active:scale-[0.98] disabled:opacity-50"
          >
            {placing ? "Placing Order..." : "Confirm & Place Order"}
          </button>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              disabled={placing}
              className="rounded-xl border border-forest/20 px-3 py-2.5 text-xs font-semibold text-forest hover:bg-ivory"
            >
              Cancel
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function OrderTrackerCard({
  order,
  onRefresh,
  onCancel,
  onDismiss,
  loading,
  error,
}: {
  order: ActiveOrderData;
  onRefresh: (orderId: string) => void;
  onCancel: (orderId: string) => void;
  onDismiss?: (orderId: string) => void;
  loading: boolean;
  error?: string | null;
}) {
  const {
    activeIndex,
    isCancelled,
    isDelivered,
    badgeLabel,
    stages,
  } = getOrderTimelineState(order.status);

  return (
    <div className="genie-enter overflow-hidden rounded-2xl border border-forest/15 bg-surface shadow-md">
      <div
        className={`flex items-center justify-between px-4 py-3 ${
          isCancelled
            ? "bg-terracotta/15 text-terracotta"
            : "bg-sage text-forest"
        }`}
      >
        <div className="flex items-center gap-2">
          {!isCancelled && <MirchiJin mood="celebrate" size="sm" />}
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-wider">
              {isCancelled
                ? "Order Cancelled"
                : isDelivered
                  ? "Order Delivered"
                  : "Live Order"}
            </p>
            <h3 className="font-display text-sm font-bold">
              {order.restaurants?.name || "Your Order"}
            </h3>
          </div>
        </div>
        <span className="font-mono text-xs font-bold">
          ₹{order.total_amount}
        </span>
      </div>

      <div className="space-y-3 p-4 text-xs text-forest">
        <div className="flex items-center justify-between font-mono text-[11px] text-forest/75">
          <span>ID: {order.id.slice(0, 8)}...</span>
          <span className="rounded-full bg-ivory px-2 py-0.5 font-semibold text-forest">
            {badgeLabel}
          </span>
        </div>

        {!isCancelled && (
          <div className="grid grid-cols-5 gap-1 pt-1" aria-label="Order progress">
            {stages.map((stage, idx) => {
              const active = activeIndex >= 0 && idx <= activeIndex;
              return (
                <div key={stage.status} className="flex flex-col items-center gap-1">
                  <div
                    data-stage={stage.status}
                    data-active={active ? "true" : "false"}
                    className={`h-1.5 w-full rounded-full ${
                      active ? "bg-terracotta" : "bg-forest/15"
                    }`}
                  />
                  <span
                    className={`text-[9px] ${
                      active ? "font-semibold text-forest" : "text-forest/65"
                    }`}
                  >
                    {stage.label}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-terracotta/40 bg-terracotta/10 px-3 py-2 text-[11px] text-terracotta"
          >
            {error}
          </p>
        )}

        <div className="flex items-center gap-2 pt-1">
          {!isCancelled && !isDelivered && (
            <button
              type="button"
              disabled={loading}
              onClick={() => onRefresh(order.id)}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-forest/20 bg-ivory py-2 text-xs font-semibold text-forest hover:bg-sage/40 disabled:opacity-50"
            >
              <RefreshIcon size={13} />
              <span>{loading ? "Updating..." : "Refresh Status"}</span>
            </button>
          )}

          {!isCancelled && !isDelivered && (
            <button
              type="button"
              disabled={loading}
              onClick={() => onCancel(order.id)}
              className="rounded-xl border border-terracotta/40 bg-terracotta/10 px-3 py-2 text-xs font-semibold text-terracotta hover:bg-terracotta/20 disabled:opacity-50"
            >
              Cancel
            </button>
          )}

          {(isCancelled || isDelivered) && onDismiss && (
            <button
              type="button"
              onClick={() => onDismiss(order.id)}
              className="flex-1 rounded-xl border border-forest/20 bg-ivory py-2 text-xs font-semibold text-forest hover:bg-sage/40"
            >
              Dismiss
            </button>
          )}
        </div>

        {isDelivered && (
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-forest">
            <CheckCircleIcon size={14} className="text-forest" />
            Delivered! Enjoy your meal.
          </p>
        )}
      </div>
    </div>
  );
}
