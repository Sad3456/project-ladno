from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from backend.auth import router as auth_router
from backend.db import connect
from backend.room_routes import router as room_router

app = FastAPI(title="Ладно")
app.include_router(auth_router)
app.include_router(room_router)


@app.get("/api/health")
def health():
    with connect() as conn:
        database = conn.execute("SELECT current_database()").fetchone()[0]
        profiles = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]

    return {"database": database, "profiles": profiles}


frontend = Path(__file__).resolve().parent / "frontend"
app.mount("/", StaticFiles(directory=frontend, html=True))