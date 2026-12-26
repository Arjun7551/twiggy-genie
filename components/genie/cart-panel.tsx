"use client";

import Link from "next/link";
import { getCartEmptyPresentation, isActiveOrderStatus } from "@/lib/commerce/order-ui";
import { MinusIcon, PlusIcon, ShoppingBagIcon, TrashIcon } from "./icons";
import { OrderPreviewCard, OrderTrackerCard } from "./commerce-cards";
import { MirchiJin } from "./mirchi-jin";
import type {
  ActiveOrderData,
  CartData,
  OrderPreviewData,
  UserProfileSummary,
} from "./types";

export function CartPanel({
  profile,
  cart,
  cartLoading,
  cartError,
  preview,
  previewLoading,
  previewError,
  placingOrder,
  placeError,
  orders,
  orderLoading,
  orderError,
  onUpdateQty,
  onRemoveItem,
  onRequestPreview,
  onRefreshCart,
  onConfirmOrder,
  onDismissPreview,
  onRefreshOrder,
  onCancelOrder,
  onDismissOrder,
  onCloseMobile,
}: {
  profile: UserProfileSummary;
  cart: CartData;
  cartLoading: boolean;
  cartError: string | null;
  preview: OrderPreviewData | null;
  previewLoading: boolean;
  previewError: string | null;
  placingOrder: boolean;
  placeError: string | null;
  orders: ActiveOrderData[];
  orderLoading: boolean;
  orderError: string | null;
  onUpdateQty: (cartItemId: string, quantity: number) => void;
  onRemoveItem: (cartItemId: string) => void;
  onRequestPreview: () => void;
  onRefreshCart: () => void;
  onConfirmOrder: (confirmationId: string, highValueConfirmationId: string | null) => void;
  onDismissPreview: () => void;
  onRefreshOrder: (orderId: string) => void;
  onCancelOrder: (orderId: string) => void;
  onDismissOrder: (orderId: string) => void;
  onCloseMobile?: () => void;
}) {
  const hasActiveOrder = orders.some((order) => isActiveOrderStatus(order.status));
  const cartBodyState = getCartEmptyPresentation({
    itemCount: cart.items.length,
    hasActiveOrder,
    cartLoading,
    cartError,
  });
  return (
    <aside
      aria-label="Your Kulhad Cart and Order Summary"
      className="flex h-full flex-col overflow-hidden rounded-3xl border border-forest/15 bg-surface shadow-md"
    >
      {/* Terracotta gradient header */}
      <div className="flex items-center justify-between bg-gradient-to-r from-terracotta to-saffron px-5 py-4 text-surface">
        <div className="flex items-center gap-2.5">
          <div className="rounded-xl bg-surface/20 p-2">
            <ShoppingBagIcon size={18} />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold leading-tight">
              Your Kulhad Cart
            </h2>
            <p className="font-mono text-[11px] text-surface/90">
              {cart.itemCount} item{cart.itemCount === 1 ? "" : "s"} · ₹
              {cart.subtotal}
            </p>
          </div>
        </div>

        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close cart panel"
            className="rounded-lg bg-surface/20 px-2.5 py-1 text-xs font-semibold text-surface hover:bg-surface/30 lg:hidden"
          >
            Close
          </button>
        )}
      </div>

      {/* Scrollable body */}
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {orders.map((order) => (
          <OrderTrackerCard
            key={order.id}
            order={order}
            onRefresh={onRefreshOrder}
            onCancel={onCancelOrder}
            onDismiss={onDismissOrder}
            loading={orderLoading}
            error={orderError}
          />
        ))}

        {preview && (
          <OrderPreviewCard
            preview={preview}
            onConfirm={onConfirmOrder}
            onDismiss={onDismissPreview}
            placing={placingOrder}
            error={placeError}
          />
        )}

        {cartError && (
          <p
            role="alert"
            className="rounded-xl border border-terracotta/40 bg-terracotta/10 px-3 py-2 text-xs font-medium text-terracotta"
          >
            {cartError}
          </p>
        )}

        {previewError && (
          <p
            role="alert"
            className="rounded-xl border border-terracotta/40 bg-terracotta/10 px-3 py-2 text-xs font-medium text-terracotta"
          >
            {previewError}
          </p>
        )}

        {cartBodyState === "loading" ? (
          <p className="py-8 text-center text-xs font-medium text-forest/65" role="status">
            Checking your saved cart...
          </p>
        ) : cartBodyState === "error" ? (
          <div role="alert" className="py-8 text-center">
            <p className="text-xs font-semibold text-terracotta">{cartError}</p>
            <button type="button" onClick={onRefreshCart} className="mt-2 rounded-lg bg-saffron px-3 py-1.5 text-xs font-bold text-forest">Try again</button>
            {cartError?.includes("session expired") && <Link href="/login" className="ml-2 text-xs font-bold text-terracotta underline">Log in</Link>}
          </div>
        ) : cartBodyState === "active_order_only" ? null : cartBodyState === "empty_cart" ? (
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <div className="relative mb-1 flex h-28 items-center justify-center">
              <span aria-hidden="true" className="absolute h-20 w-20 rounded-full bg-saffron/20 blur-2xl" />
              <MirchiJin mood="welcome" size="lg" animate className="relative drop-shadow-[0_8px_10px_rgba(23,60,53,0.2)]" />
            </div>
            <h3 className="mt-3 font-display text-base font-bold text-forest">
              Your cart is empty
            </h3>
            <p className="mt-1 max-w-[230px] text-xs leading-relaxed text-forest/75">
              Ask Mirchi-Jin for dishes in{" "}
              <span className="font-semibold text-forest">
                {profile.city || "your city"}
              </span>{" "}
              or tap Add to Cart on any dish card.
            </p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {cart.items.map((item) => (
              <li
                key={item.cartItemId}
                className="flex items-center justify-between gap-2 rounded-2xl border border-forest/15 bg-ivory/60 p-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-forest">
                    {item.name}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-forest/75">
                    ₹{item.unitPrice} × {item.quantity} ={" "}
                    <span className="font-bold text-forest">
                      ₹{item.itemTotal}
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={cartLoading}
                    aria-label={`Decrease quantity of ${item.name}`}
                    onClick={() =>
                      item.quantity <= 1
                        ? onRemoveItem(item.cartItemId)
                        : onUpdateQty(item.cartItemId, item.quantity - 1)
                    }
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-forest/20 bg-surface text-forest hover:bg-ivory disabled:opacity-50"
                  >
                    <MinusIcon size={12} />
                  </button>
                  <span className="w-6 text-center font-mono text-xs font-bold text-forest">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    disabled={cartLoading || item.quantity >= 20}
                    aria-label={`Increase quantity of ${item.name}`}
                    onClick={() =>
                      onUpdateQty(item.cartItemId, item.quantity + 1)
                    }
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-forest/20 bg-surface text-forest hover:bg-ivory disabled:opacity-50"
                  >
                    <PlusIcon size={12} />
                  </button>
                  <button
                    type="button"
                    disabled={cartLoading}
                    aria-label={`Remove ${item.name}`}
                    onClick={() => onRemoveItem(item.cartItemId)}
                    className="ml-1 flex h-7 w-7 items-center justify-center rounded-lg text-terracotta hover:bg-terracotta/15 disabled:opacity-50"
                  >
                    <TrashIcon size={13} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {!profile.hasAddress && (
          <div className="rounded-2xl border border-saffron/60 bg-saffron/15 p-3.5 text-left">
            <p className="text-xs font-bold text-forest">
              Delivery address needed
            </p>
            <p className="mt-1 text-[11px] text-forest/80">
              Save your delivery address before previewing an order.
            </p>
            <Link
              href="/profile"
              className="mt-2 inline-block rounded-lg bg-saffron px-3 py-1.5 text-xs font-bold text-forest"
            >
              Update Profile
            </Link>
          </div>
        )}
      </div>

      {/* Footer totals & preview CTA */}
      {cart.items.length > 0 && (
        <div className="space-y-2.5 border-t border-dashed border-forest/20 bg-ivory/70 p-4">
          <div className="flex justify-between text-xs text-forest/80">
            <span>Subtotal</span>
            <span className="font-mono font-semibold">₹{cart.subtotal}</span>
          </div>
          <div className="flex items-center justify-between rounded-xl bg-sage px-3 py-2 text-xs font-bold text-forest">
            <span>Estimated Total</span>
            <span className="font-mono text-sm">₹{cart.subtotal}</span>
          </div>
          <button
            type="button"
            disabled={previewLoading || cartLoading}
            onClick={onRequestPreview}
            className="w-full rounded-xl bg-saffron py-2.5 text-xs font-bold text-forest shadow-sm transition-transform hover:brightness-95 active:scale-[0.98] disabled:opacity-50"
          >
            {previewLoading ? "Calculating ETA & Preview..." : "Preview Order →"}
          </button>
        </div>
      )}
    </aside>
  );
}
