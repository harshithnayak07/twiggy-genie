# Twiggy Genie

Food ordering through a React web app, a Groq-powered chat assistant (Genie), and an authenticated Streamable HTTP MCP server backed by FastAPI and PostgreSQL.

Built for **AccioJob India AI Open — Round 2 (AI Engineer, Build)**. For system boundaries, data flow, and safety invariants, see [ARCHITECTURE.md](ARCHITECTURE.md).

## What's included

- **Web app (`frontend/`)** — Account signup/login, saved diet/allergen/budget/city profile, restaurant directory with filters, dish menus with prices and allergen tags, live cart, order preview with 5-minute expiry, order history, cancellation, and Genie chat with streamed tool calls.
- **Genie agent (`backend/app/genie/`)** — Multi-turn assistant using Groq (`openai/gpt-oss-20b` by default) that calls the MCP server over Streamable HTTP and streams `tool`, `done`, and `error` events via SSE.
- **Authenticated MCP server (`/mcp`)** — Stateless Streamable HTTP endpoint exposing 8 bearer-authenticated tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, and `cancel_order`.
- **Guardrails & checkout safety** — Diet, allergen, budget, open-restaurant, and delivery-city checks run on the backend for both REST and MCP calls. Placing an order requires explicit approval via the approval endpoint; totals above ₹2,000 require a second approval.
- **Evaluation endpoint** — `POST /api/eval/token` accepts `diet`, `allergens`, `city`, and `budget`, creates a fresh isolated user, and returns a bearer token.

## Stack

- **Backend:** Python 3.10+, FastAPI, SQLAlchemy 2, Alembic, PostgreSQL, PyJWT, Argon2, MCP Python SDK, Groq SDK
- **Frontend:** Node.js 22.12+, React 19, Vite 7, Radix Dialog, Lucide icons

## Local setup

### 1. Environment

Copy `.env.example` to `.env` in the repo root and fill in the required values:

```env
DATABASE_URL=postgresql+psycopg://...
TEST_DATABASE_URL=postgresql+psycopg://...
JWT_SECRET=your-random-secret
JWT_EXPIRY_MINUTES=30
MCP_ALLOWED_HOSTS=
MCP_ALLOWED_ORIGINS=
GROQ_API_KEY=gsk_...
GROQ_MODEL=openai/gpt-oss-20b
GENIE_MCP_URL=http://127.0.0.1:8000/mcp
```

### 2. Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python -m alembic upgrade head
.\.venv\Scripts\python -m uvicorn app.main:app
```

FastAPI serves `/api/health` at `http://localhost:8000` and MCP at `http://127.0.0.1:8000/mcp`.

To seed the official catalog dataset (120 restaurants, 3,000 dishes) if the database is empty, run the seed module in `backend/app/scripts/seed.py`.

### 3. Frontend

In a second terminal:

```powershell
cd frontend
npm ci
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` requests to `http://127.0.0.1:8000`.

### 4. Build and tests

```powershell
# Backend tests (requires PostgreSQL via TEST_DATABASE_URL)
cd backend
.\.venv\Scripts\python -m pytest tests -q

# Frontend production build
cd frontend
npm run build
```

## Key endpoints

| Area | Endpoint |
| --- | --- |
| Health | `GET /api/health` |
| Auth & profile | `POST /api/auth/register`, `POST /api/auth/login`, `GET / PATCH /api/profile` |
| Catalog | `GET /api/restaurants`, `GET /api/restaurants/{id}/menu`, `GET /api/dishes/{id}` |
| Cart & orders | `GET / POST /api/cart`, `GET /api/orders`, `GET /api/orders/{id}`, `POST /api/orders/{id}/cancel` |
| Checkout approval | `POST /api/orders/{id}/confirm`, `POST /api/orders/{id}/approve-high-total`, `POST /api/orders/{id}/place` |
| Genie chat (SSE) | `POST /api/genie/conversations`, `GET /api/genie/conversations/{id}`, `POST /api/genie/conversations/{id}/messages?stream=true`, `POST /api/genie/conversations/{id}/approval` |
| MCP | `POST /mcp` (Streamable HTTP, `Authorization: Bearer <token>`) |
| Evaluation | `POST /api/eval/token` |

## Known gaps before public deployment

- Registration and login abuse throttling is not implemented yet.
- Formal end-to-end evaluation across 25+ official intents with all five organizer metrics has not been recorded in the repo yet.
- Live deployment URL and final git commit/push of the latest frontend and commerce changes should be completed before submission.

## AI usage

Codex assisted with backend implementation and test writing through Stage 6 (auth, catalog seeding, commerce guardrails, MCP server, and Genie orchestration). Antigravity assisted with the pre-submission code review and documentation (`README.md`, `ARCHITECTURE.md`). Project direction, review, and commit approvals were handled by the author.
