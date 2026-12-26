"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CartPanel } from "./cart-panel";
import { ChatPanel } from "./chat-panel";
import {
  FlameIcon,
  LeafIcon,
  MapPinIcon,
  ShoppingBagIcon,
  SparklesIcon,
  UserIcon,
} from "./icons";
import { MirchiJin } from "./mirchi-jin";
import type {
  ActiveOrderData,
  CartData,
  DishCardData,
  OrderPreviewData,
  UserProfileSummary,
} from "./types";

const EMPTY_CART: CartData = { items: [], itemCount: 0, subtotal: 0 };

export function GenieWorkspace({
  profile,
  initialActiveOrders = [],
}: {
  profile: UserProfileSummary;
  initialActiveOrders?: ActiveOrderData[];
}) {
  const [cart, setCart] = useState<CartData>(EMPTY_CART);
  const [cartLoading, setCartLoading] = useState(true);
  const [cartError, setCartError] = useState<string | null>(null);
  const [addingDishId, setAddingDishId] = useState<string | null>(null);

  const [preview, setPreview] = useState<OrderPreviewData | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [placingOrder, setPlacingOrder] = useState(false);
  const [placeError, setPlaceError] = useState<string | null>(null);

  const [orders, setOrders] = useState<ActiveOrderData[]>(initialActiveOrders);
  const [orderLoading, setOrderLoading] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const orderReqSeqRef = useRef<Record<string, number>>({});

  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  const refreshCart = useCallback(async () => {
    try {
      const res = await fetch("/api/cart", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(res.status === 401 ? "Your session expired. Please log in again." : data.error || "Could not load your saved cart.");
      }
      setCart({
        cartId: data.cartId,
        items: Array.isArray(data.items) ? data.items : [],
        itemCount: Number(data.itemCount ?? 0),
        subtotal: Number(data.subtotal ?? 0),
      });
      setCartError(null);
    } catch {
      setCartError("Your saved cart could not be loaded. Please try again.");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/cart", { cache: "no-store" });
        const data = await res.json();
        if (!res.ok) throw new Error(res.status === 401 ? "Your session expired. Please log in again." : "Cart request failed.");
        if (cancelled) return;
        setCart({
          cartId: data.cartId,
          items: Array.isArray(data.items) ? data.items : [],
          itemCount: Number(data.itemCount ?? 0),
          subtotal: Number(data.subtotal ?? 0),
        });
        setCartError(null);
      } catch (error) {
        if (!cancelled) setCartError(error instanceof Error ? error.message : "Your saved cart could not be loaded. Please try again.");
      } finally {
        if (!cancelled) setCartLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleAddDish(dish: DishCardData) {
    setAddingDishId(dish.id);
    setCartError(null);
    setPreview(null);
    try {
      const res = await fetch("/api/cart/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dishId: dish.id, quantity: 1 }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not add dish to cart.");
      }
      await refreshCart();
    } catch (err) {
      setCartError(
        err instanceof Error ? err.message : "Could not add dish to cart.",
      );
    } finally {
      setAddingDishId(null);
    }
  }

  async function handleUpdateQty(cartItemId: string, quantity: number) {
    setCartLoading(true);
    setCartError(null);
    setPreview(null);
    try {
      const res = await fetch("/api/cart/items", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cartItemId, quantity }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not update item quantity.");
      }
      await refreshCart();
    } catch (err) {
      setCartError(
        err instanceof Error ? err.message : "Could not update item quantity.",
      );
    } finally {
      setCartLoading(false);
    }
  }

  async function handleRemoveItem(cartItemId: string) {
    setCartLoading(true);
    setCartError(null);
    setPreview(null);
    try {
      const res = await fetch(
        `/api/cart/items?cartItemId=${encodeURIComponent(cartItemId)}`,
        { method: "DELETE" },
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not remove item.");
      }
      await refreshCart();
    } catch (err) {
      setCartError(
        err instanceof Error ? err.message : "Could not remove item.",
      );
    } finally {
      setCartLoading(false);
    }
  }

  async function handleRequestPreview() {
    setPreviewLoading(true);
    setPreviewError(null);
    setPlaceError(null);
    try {
      const res = await fetch("/api/orders/preview", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not generate order preview.");
      }
      setPreview(data as OrderPreviewData);
    } catch (err) {
      setPreviewError(
        err instanceof Error ? err.message : "Could not generate order preview.",
      );
    } finally {
      setPreviewLoading(false);
    }
  }

  function upsertOrder(updated: ActiveOrderData) {
    setOrders((prev) => {
      const exists = prev.some((o) => o.id === updated.id);
      if (!exists) return [updated, ...prev];
      return prev.map((o) => (o.id === updated.id ? updated : o));
    });
  }

  function handleDismissOrder(orderId: string) {
    setOrders((prev) => prev.filter((o) => o.id !== orderId));
  }

  async function handleRefreshOrder(orderId: string) {
    const seq = (orderReqSeqRef.current[orderId] ?? 0) + 1;
    orderReqSeqRef.current[orderId] = seq;
    setOrderLoading(true);
    setOrderError(null);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not load order status.");
      }
      if (orderReqSeqRef.current[orderId] !== seq) return;
      upsertOrder(data.order as ActiveOrderData);
    } catch (err) {
      if (orderReqSeqRef.current[orderId] !== seq) return;
      setOrderError(
        err instanceof Error ? err.message : "Could not load order status.",
      );
    } finally {
      if (orderReqSeqRef.current[orderId] === seq) {
        setOrderLoading(false);
      }
    }
  }

  async function handleConfirmOrder(confirmationId: string, highValueConfirmationId: string | null) {
    setPlacingOrder(true);
    setPlaceError(null);
    try {
      const res = await fetch("/api/orders/place", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmationId, highValueConfirmationId }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not place order.");
      }
      setPreview(null);
      await refreshCart();
      if (data.orderId) {
        await handleRefreshOrder(data.orderId);
      }
    } catch (err) {
      setPlaceError(
        err instanceof Error ? err.message : "Could not place order.",
      );
    } finally {
      setPlacingOrder(false);
    }
  }

  async function handleCancelOrder(orderId: string) {
    setOrderLoading(true);
    setOrderError(null);
    try {
      const res = await fetch(
        `/api/orders/${encodeURIComponent(orderId)}/cancel`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: "Cancelled by customer" }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not cancel order.");
      }
      await handleRefreshOrder(orderId);
    } catch (err) {
      setOrderError(
        err instanceof Error ? err.message : "Could not cancel order.",
      );
    } finally {
      setOrderLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-ivory text-forest">
      {/* Top Brand & Context Header */}
      <header className="sticky top-0 z-20 border-b border-forest/15 bg-ivory/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <MirchiJin mood="welcome" size="sm" />
            <div className="flex items-center gap-2">
              <span className="font-display text-xl font-extrabold tracking-tight text-forest">
                Twiggy Genie
              </span>
              <span className="hidden items-center gap-1 rounded-full bg-terracotta px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-surface sm:inline-flex">
                <SparklesIcon size={10} />
                AI Food Assistant
              </span>
            </div>
          </div>

          <nav
            aria-label="Profile preferences and cart"
            className="flex items-center gap-2"
          >
            <Link
              href="/profile"
              className="hidden items-center gap-2 rounded-full border border-forest/15 bg-surface px-3 py-1.5 text-xs font-semibold text-forest shadow-sm transition-colors hover:border-saffron md:inline-flex"
            >
              <span className="inline-flex items-center gap-1">
                <MapPinIcon size={13} className="text-terracotta" />
                {profile.city || "Set city"}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-sage px-2 py-0.5 capitalize">
                <LeafIcon size={12} className="text-forest" />
                {profile.diet}
              </span>
              {profile.allergens.length > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-terracotta/15 px-2 py-0.5 text-terracotta">
                  <FlameIcon size={12} />
                  No {profile.allergens.join(", ")}
                </span>
              )}
              {profile.budget !== null && (
                <span className="font-mono text-forest/80">
                  ≤₹{profile.budget}
                </span>
              )}
            </Link>

            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-saffron px-3.5 py-1.5 text-xs font-bold text-forest shadow-sm lg:hidden"
            >
              <ShoppingBagIcon size={15} />
              <span>Cart ({cart.itemCount})</span>
            </button>

            <Link
              href="/profile"
              aria-label="Edit profile"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-forest/20 bg-surface text-forest shadow-sm hover:border-terracotta hover:bg-ivory"
            >
              <UserIcon size={16} />
            </Link>
          </nav>
        </div>
      </header>

      {/* Main Responsive Workspace */}
      <main className="mx-auto grid w-full max-w-7xl flex-1 gap-5 px-4 py-5 sm:px-6 lg:grid-cols-[1fr_370px]">
        <ChatPanel
          profile={profile}
          addingDishId={addingDishId}
          placingOrder={placingOrder}
          placeError={placeError}
          onAddDish={handleAddDish}
          onCartUpdated={() => void refreshCart()}
          onPreviewReceived={(p) => setPreview(p)}
          onConfirmOrder={(id, confirmedId) => void handleConfirmOrder(id, confirmedId)}
        />

        <div className="hidden lg:sticky lg:top-20 lg:block lg:h-[calc(100vh-108px)]">
          <CartPanel
            profile={profile}
            cart={cart}
            cartLoading={cartLoading}
            cartError={cartError}
            preview={preview}
            previewLoading={previewLoading}
            previewError={previewError}
            placingOrder={placingOrder}
            placeError={placeError}
            orders={orders}
            orderLoading={orderLoading}
            orderError={orderError}
            onUpdateQty={(id, qty) => void handleUpdateQty(id, qty)}
            onRemoveItem={(id) => void handleRemoveItem(id)}
            onRequestPreview={() => void handleRequestPreview()}
            onRefreshCart={() => void refreshCart()}
            onConfirmOrder={(id, confirmedId) => void handleConfirmOrder(id, confirmedId)}
            onDismissPreview={() => setPreview(null)}
            onRefreshOrder={(id) => void handleRefreshOrder(id)}
            onCancelOrder={(id) => void handleCancelOrder(id)}
            onDismissOrder={handleDismissOrder}
          />
        </div>
      </main>

      {/* Mobile Slide-Over Cart Drawer */}
      {mobileCartOpen && (
        <div
          className="fixed inset-0 z-40 flex justify-end bg-forest/40 backdrop-blur-[1px] lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Cart drawer"
        >
          <div className="h-full w-full max-w-sm bg-ivory p-4">
            <CartPanel
              profile={profile}
              cart={cart}
              cartLoading={cartLoading}
              cartError={cartError}
              preview={preview}
              previewLoading={previewLoading}
              previewError={previewError}
              placingOrder={placingOrder}
              placeError={placeError}
              orders={orders}
              orderLoading={orderLoading}
              orderError={orderError}
              onUpdateQty={(id, qty) => void handleUpdateQty(id, qty)}
              onRemoveItem={(id) => void handleRemoveItem(id)}
              onRequestPreview={() => void handleRequestPreview()}
              onRefreshCart={() => void refreshCart()}
              onConfirmOrder={(id, confirmedId) => void handleConfirmOrder(id, confirmedId)}
              onDismissPreview={() => setPreview(null)}
              onRefreshOrder={(id) => void handleRefreshOrder(id)}
              onCancelOrder={(id) => void handleCancelOrder(id)}
              onDismissOrder={handleDismissOrder}
              onCloseMobile={() => setMobileCartOpen(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
