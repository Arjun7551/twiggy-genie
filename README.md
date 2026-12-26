# Twiggy Genie

AI-powered food discovery and ordering assistant built for **India AI Open Round 2**.

- **Production URL**: https://twiggy-genie-food-delivery-ai.vercel.app/
- **GitHub Repository**: https://github.com/Arjun7551/twiggy-genie
- **Architecture Reference**: [ARCHITECTURE.md](./ARCHITECTURE.md)

---

## Features Implemented (M1–M6)

- **M1 — Authentication & Profiles**: Supabase email/password signup and login, PKCE auth callback, geocoded delivery address, city, diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, and max order budget with profile-completion routing.
- **M2 — Commerce APIs**: Restaurant search (with Google Routes ETA filtering), menus, cart management (`GET /api/cart`, `POST`/`PATCH`/`DELETE /api/cart/items`), order preview (`POST /api/orders/preview`), order placement (`POST /api/orders/place`), live order tracking (`GET /api/orders/[id]`), and cancellation (`POST /api/orders/[id]/cancel`).
- **M3 — Remote MCP Server**: Stateless Streamable HTTP MCP server at `/mcp` with Supabase bearer-token authentication and 8 user-scoped tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`).
- **M4 — AI Ordering Experience**: Server-side Gemini (`gemini-3.5-flash-lite`) chat orchestration at `POST /api/chat` streaming NDJSON text and tool-call traces, persisted conversation history, restaurant/dish cards, live Kulhad Cart, explicit order preview & confirmation, and persisted active order tracking.
- **M5 — Safety & Commerce Guardrails**: PostgreSQL-enforced diet, allergen, and budget checks inside `SECURITY DEFINER` cart/order RPCs, high-value (> ₹2,000) acknowledgment, single-use 10-minute order previews, autonomous `place_order` blocking, and untrusted-catalog-data framing.
- **M6 — Offline Evaluation & Eval Token**: `POST /api/eval/token` for automated evaluation user/token provisioning and `npm run evaluate:m6` for deterministic fixture evaluation across `intents.json`.

---

## Tech Stack

- **Framework**: Next.js `16.5.3` (App Router, Turbopack, `cacheComponents: true`), React `19.3.1`, TypeScript `^5`
- **Styling**: Tailwind CSS `4.3.3` (`@tailwindcss/turbopack`)
- **Backend & Auth**: Supabase Auth & PostgreSQL (`@supabase/ssr`, `@supabase/supabase-js`)
- **AI & Protocol**: `@google/genai` (`^3.12.0`), `@modelcontextprotocol/sdk` (`^1.32.3`), `zod` (`^4.6.7`)
- **Location Services**: Google Geocoding API & Google Routes API

---

## Local Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env.local` and fill in your credentials:

```bash
cp .env.example .env.local
```

Required variables (from [`.env.example`](./.env.example)):

| Variable | Scope | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public | Supabase anonymous/publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only | Admin key required for `POST /api/eval/token` |
| `GOOGLE_MAPS_API_KEY` | Server-only | Google Geocoding & Routes API key |
| `GEMINI_API_KEY` | Server-only | Google AI Studio API key (Gemini Developer API) |
| `GEMINI_MODEL` | Server-only | Optional override (`gemini-3.5-flash-lite` \| `gemini-3.8-flash`; defaults to `gemini-3.5-flash-lite`) |

Never commit `.env.local` or expose `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, or `GOOGLE_MAPS_API_KEY` in client code.

### 3. Supabase Database & Migrations

Apply the forward migrations in `supabase/migrations/` in chronological order (do not re-apply modified historical migrations):

1. `supabase/migrations/20260622000100_cart_order_preview_integrity.sql` — Atomic cart/preview/order RPCs and table write revocations.
2. `supabase/migrations/20260623000100_enforce_profile_commerce_constraints.sql` — Server-side diet, allergen, and budget enforcement in cart RPCs.
3. `supabase/migrations/20260624000100_genie_conversation_history.sql` — Persisted Genie conversation and message tables with RLS.
4. `supabase/migrations/20260625000100_enforce_high_value_order_confirmation.sql` — High-value (> ₹2,000) order confirmation guard.
5. `supabase/migrations/20260626000100_normalize_commerce_allergens_forward.sql` — Canonical allergen normalization triggers and backfill.

---

## Development & Build Commands

```bash
# Start development server
npm run dev

# Typecheck, lint, and production build
npx tsc --noEmit
npm run lint
npm run build
npm run start
```

---

## Testing & M6 Evaluation

### Automated Unit & Integration Tests

```bash
node --test tests/*.test.mjs
```

Verified locally: **71/71 tests passed** (covering M2/M3 commerce & security, M4 chat/orchestration, M5 diet/allergen/budget/high-value guards, `/api/eval/token`, and active order persistence/UI).

### M6 Offline Evaluation

```bash
npm run evaluate:m6
```

`scripts/m6-evaluate.mjs` reads `intents.json` (40 rows, 13 distinct intent texts) and evaluates the production chat orchestrator, dietary/allergen filters, cart constraint helpers, and autonomous `place_order` policy against **deterministic local mock fixtures**. No Supabase, Gemini, Google Maps, network, or real user data is used.

| Metric | Latest Verified Result |
| --- | ---: |
| Intents evaluated | 40 |
| Distinct intent texts | 13 |
| Offline fixture assertions | 40 successful, 0 failed, 0 skipped |
| Offline assertion success rate | 100% (40/40) |
| Live Gemini intent outcomes | 40 unverified (not executed by this runner) |
| Dietary, allergen & budget fixture violations | 0 |
| Average requested tool calls per intent | 3.35 |
| Average local fixture latency | 0.14 ms |
| API cost | Not measured (no external API calls) |

*Note: The 100% figure reflects scripted offline fixture assertions only and is not a claim of live Gemini end-to-end task completion.*

---

## AI Usage Disclosure

- **Runtime AI**: Twiggy Genie uses the Google Gemini Developer API (`@google/genai`, `gemini-3.5-flash-lite`) for natural-language understanding and MCP tool orchestration.
- **Development Assistance**: AI coding assistants were used during development for implementation, refactoring, security auditing, and test authoring, with all code verified via TypeScript, ESLint, unit tests, and production builds.
