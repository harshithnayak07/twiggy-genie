# Architecture

Twiggy Genie is a modular FastAPI monolith with a React/Vite client. REST routes and MCP tools share the same service layer, so every diet, allergen, budget, ETA, and approval rule runs in one place regardless of whether a user clicks in the browser or talks to Genie.

## Component map

```text
frontend/src/
  account/       Login, registration, and profile dialog
  auth/          Client session handling
  restaurants/   Restaurant search, filters, and cards
  menu/          Dish browsing, filters, prices, and add-to-cart
  cart/          Live cart, order preview countdown, and explicit approval flow
  orders/        Order history, simulated tracking progress, and cancellation
  chat/          Genie SSE streaming UI, tool-call trace, and inline approval cards

backend/app/
  core/          Settings, PostgreSQL engine, dependencies, JWT/Argon2 security
  models/        SQLAlchemy ORM models (users, catalog, commerce, chat)
  schemas/       Pydantic request/response contracts
  repositories/  Database queries with row locking and per-user filtering
  services/      Commerce logic, ETA calculation, order status simulator, identity
  guardrails/    Diet, allergen, closed-restaurant, quantity, and budget checks
  routers/       FastAPI REST routes (identity, commerce, genie, evaluation)
  mcp/           Stateless Streamable HTTP server (/mcp) and 8 tool definitions
  genie/         Groq provider client, MCP client, turn orchestration, text sanitization
  scripts/       Catalog seed script
```

## Request flow

```mermaid
flowchart LR
    UI[React / Vite UI] -->|REST + Bearer JWT| API[FastAPI Routers]
    UI -->|SSE stream| GENIE[Genie Agent]
    EXT[External AI Assistant] -->|Streamable HTTP + Bearer JWT| MCP[/mcp Server/]
    GENIE -->|Groq Tool Calls| MCP
    GENIE -->|LLM Completions| GROQ[Groq API]
    API --> SVC[Commerce & Identity Services]
    MCP --> SVC
    SVC --> GUARD[Guardrails]
    SVC --> REPO[Repositories]
    REPO --> DB[(PostgreSQL)]
```

1. **Direct browsing:** The React app calls `/api/restaurants`, `/api/restaurants/{id}/menu`, `/api/dishes/{id}`, `/api/cart`, and `/api/orders` with the user's JWT bearer token.
2. **Genie chat:** `POST /api/genie/conversations/{id}/messages?stream=true` runs the Groq tool loop against the local `/mcp` server using the caller's bearer token, streaming each `tool` event before sending `done` (or `error`).
3. **Approval & placement:** `preview_order` creates a quoted `Order` row with a 5-minute expiry and a hashed confirmation token. Genie strips `confirmation_token` from the tool output shown in the transcript and returns a `PendingApproval` object separately. Placement only runs after the user clicks the approval action (`confirm`, plus `high_total` for orders above ₹2,000).
4. **Delivery & tracking:** `services/delivery.py` computes travel time from Haversine distance at 25 km/h (`ceil`, minimum 1 minute) using the user's coordinates or city centroid, then adds dish prep time. Order status advances over time from `confirmed` → `preparing` → `out_for_delivery` → `delivered`.

## Invariants

- **Shared service boundary:** REST routes and MCP tools both call `app/services/commerce.py`. No business rules live in routers or MCP wrappers.
- **Per-user isolation:** Every cart, order, profile, and conversation query scopes by the authenticated `user_id` derived from the JWT.
- **Backend-enforced guardrails:** Closed restaurants, diet mismatches, profile allergens, city mismatches, invalid quantities (1–100), and budget overflows are rejected in `app/guardrails/commerce.py` and `app/services/commerce.py` on cart edits, previews, and placement.
- **Explicit human approval:** The Genie agent blocks direct `place_order` calls inside the LLM loop (`human_approval_required`). Tokens are hashed with SHA-256 in the database, compared in constant time, and expire after 5 minutes. Orders above ₹2,000 require a second, separate approval before `claim_confirmation` succeeds.
- **Untrusted data & secret redaction:** System prompts mark catalog fields, stored preferences, and tool outputs as untrusted data. `sanitize_chat_text` redacts Groq keys, bearer tokens, and JWT-shaped strings before sending or storing chat text.
- **Official catalog IDs:** Restaurant and dish IDs from the official dataset are preserved verbatim as primary keys.
