# Twiggy Genie — System Architecture

## High-Level Architecture

```mermaid
flowchart LR
  Browser["Browser (React 19 / Next.js UI)"] -->|Cookie Auth| NextApp["Next.js 16 App Router"]
  NextApp -->|SSR & REST| Supabase["Supabase Auth + PostgreSQL (RLS + RPCs)"]
  NextApp -->|POST /api/chat (NDJSON)| ChatOrch["Chat Orchestrator (lib/ai/)"]
  ChatOrch -->|Function Calling Stream| Gemini["Gemini Developer API (gemini-3.5-flash-lite)"]
  ChatOrch -->|Bearer JWT + Streamable HTTP| MCP["Remote MCP Server (/mcp)"]
  MCP -->|User-Scoped Client| Supabase
  NextApp -->|Geocoding & Routes| Maps["Google Maps APIs"]
  EvalRunner["Evaluation Client"] -->|POST /api/eval/token| NextApp
```

---

## 1. Next.js Frontend & API Routes

- **App Router Pages**:
  - `app/page.tsx`: Server Component (`io()` + `Suspense`) that authenticates via `supabase.auth.getUser()`, redirects incomplete profiles to `/profile`, loads persisted active orders (`loadUserActiveOrders`), and renders `GenieWorkspace`.
  - `app/login/page.tsx`, `app/signup/page.tsx`, `app/auth/callback/route.ts`: Supabase Auth flows.
  - `app/profile/page.tsx`: Profile editor for name, city, diet, allergens, budget, and geocoded delivery address.
- **REST API Routes**:
  - `app/api/restaurants/route.ts` & `app/api/restaurants/[id]/menu/route.ts`: Restaurant search (with Google Routes ETA filtering) and menus.
  - `app/api/cart/route.ts` & `app/api/cart/items/route.ts`: Cart reads and RPC-backed mutations (`POST`, `PATCH`, `DELETE`).
  - `app/api/orders/preview/route.ts`, `app/api/orders/place/route.ts`, `app/api/orders/[id]/route.ts`, `app/api/orders/[id]/cancel/route.ts`: Order lifecycle endpoints.
  - `app/api/chat/route.ts` & `app/api/conversations/route.ts`: Streaming NDJSON chat and persisted conversation history.
  - `app/api/eval/token/route.ts`: Provisions fresh evaluation users and user-scoped JWTs using server-only `SUPABASE_SERVICE_ROLE_KEY`.

---

## 2. Gemini Integration & Agent Orchestration

- `lib/ai/gemini.ts`: Configures `@google/genai` (`GoogleGenAI`) with server-only `GEMINI_API_KEY`, rejects Vertex AI flags, and restricts models to the verified free-tier allowlist (`gemini-3.5-flash-lite` default, `gemini-3.8-flash` optional).
- `lib/ai/chat-orchestrator.ts`: Runs a bounded tool-calling loop (`MAX_TOOL_ITERATIONS = 6`) with timeouts (`30s` Gemini, `15s` MCP), streams NDJSON events (`text_delta`, `tool_start`, `tool_result`, `cart_updated`, `order_preview`, `error`, `done`), and redacts sensitive tokens/keys from error messages.
- `lib/ai/mcp-bridge.ts`: Connects to `/mcp` over `StreamableHTTPClientTransport` using the authenticated user's Supabase access token (`Authorization: Bearer <token>`).

---

## 3. Remote MCP Server (`/mcp`)

- `app/mcp/route.ts` exposes a stateless `WebStandardStreamableHTTPServerTransport` endpoint (`POST`, `GET`, `DELETE`).
- `lib/mcp/auth.ts` validates the `Bearer` token via `supabase.auth.getUser(token)` and creates a user-scoped Supabase client.
- `lib/mcp/tools.ts` & `lib/mcp/schemas.ts` register the 8 Zod-validated tools:
  1. `search_restaurants`
  2. `get_menu`
  3. `view_cart`
  4. `add_to_cart`
  5. `preview_order`
  6. `place_order`
  7. `track_order`
  8. `cancel_order`

---

## 4. Supabase Auth, Database & RLS

- **Entities**:
  - `profiles`: User preferences (`full_name`, `diet`, `allergens`, `city`, `budget`, `delivery_address`, `delivery_lat`, `delivery_lng`).
  - `restaurants` & `dishes`: Catalog data (`veg_type`, `jain_friendly`, `allergens`, `price`, `prep_minutes`, `is_open`).
  - `carts` & `cart_items`: Active and checked-out user carts.
  - `order_previews`: Short-lived (10-minute), single-use (`consumed_at`) price/ETA/address snapshots.
  - `orders` & `order_items`: Persisted orders (`placed`, `accepted`, `preparing`, `out_for_delivery`, `delivered`, `cancelled`).
  - `genie_conversations` & `genie_messages`: User-scoped chat history.
- **Isolation**: Direct table writes on `carts`, `cart_items`, and `order_previews` are revoked; all mutations run through `SECURITY DEFINER` PostgreSQL RPCs (`auth.uid()` checked, `pg_advisory_xact_lock` + deterministic row locking).

---

## 5. Cart, Preview, Confirmation & Order Flow

1. User adds dishes via chat (`add_to_cart` MCP tool) or UI (`POST /api/cart/items`), both hitting `add_cart_item` RPC.
2. `POST /api/orders/preview` (or `preview_order` MCP tool) computes Google Routes distance/travel time and invokes `create_order_preview` RPC, returning a `confirmationId` valid for 10 minutes.
3. **Explicit Confirmation Gate**: `place_order` is excluded from Gemini's tool declarations (`lib/ai/tool-policy.ts`) and blocked at runtime in both the orchestrator and MCP bridge. Only a user-initiated UI click (`Confirm & Place Order` → `POST /api/orders/place`) invokes `place_order_from_preview` RPC. Orders above ₹2,000 require an additional explicit acknowledgment.
4. Active orders persist in `orders` and are restored on login/reload via `loadUserActiveOrders`.

---

## 6. Guardrails & Security Trade-Offs

- **Diet, Allergen & Budget**: Enforced both in the AI layer (`lib/ai/constraints.ts`) and atomically in PostgreSQL (`20260623000100_enforce_profile_commerce_constraints.sql` + `20260626000100_normalize_commerce_allergens_forward.sql`), preventing REST/MCP bypasses and concurrent-request budget races.
- **Prompt Injection**: Catalog fields are framed with untrusted-data boundaries (`_untrustedCatalogData: true` and system instructions), while real enforcement relies on code/DB-level tool permissions rather than regex filtering.
- **Trade-offs**:
  - `POST /api/eval/token` requires `SUPABASE_SERVICE_ROLE_KEY` server-side so evaluation users can be created and confirmed even when email verification is enabled; if absent, the endpoint fails closed with HTTP `503`.
  - M6 evaluation (`npm run evaluate:m6`) uses deterministic local fixtures for reproducibility without external API spend; live Gemini evaluation remains separate.
