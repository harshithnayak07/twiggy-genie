# Initial project status

The workspace started empty. Codex inspected the organizer's `twiggy_genie_v1` archive and wrote the Stage 1 scaffold and setup notes. The archive contains 120 restaurants, 3,000 dishes and 40 evaluation intents.

## Local startup

Use Python 3.10 or newer and Node.js 22.12 or newer. Run these commands in separate terminals.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python -m uvicorn app.main:app
```

```powershell
cd frontend
npm ci
npm run dev
```

FastAPI serves `/api/health` at `http://localhost:8000`. Open `http://localhost:5173` for the React scaffold. Stage 1 starts without a database or API keys.
