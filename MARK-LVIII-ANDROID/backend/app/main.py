"""
app/main.py — FastAPI application entrypoint for MARK LVIII Android backend.
"""
from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import get_store, router
from app.core.config import settings
from app.memory.store import MemoryStore


def create_app() -> FastAPI:
    app = FastAPI(
        title="Ninja Android Backend",
        description="Cloud-deployable FastAPI backend for the Ninja Android AI assistant.",
        version="1.0.0",
    )

    store = MemoryStore(settings.database_path)
    app.state.store = store
    app.dependency_overrides[get_store] = lambda: store

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )

    app.include_router(router)
    return app


app = create_app()
