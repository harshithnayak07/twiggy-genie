from fastapi import FastAPI

app = FastAPI(title="Twiggy Genie")


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
