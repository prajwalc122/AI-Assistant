"""
app/api/routes.py — FastAPI REST + WebSocket endpoints for MARK LVIII Android.
"""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, Field

from app.core.config import AVAILABLE_MODELS, settings
from app.core.gemini_engine import run_chat_turn
from app.core.security import require_auth, verify_ws_token
from app.memory.store import VALID_CATEGORIES, MemoryStore

router = APIRouter(prefix="/api")


def get_store() -> MemoryStore:
    # Overridden on app startup in app/main.py
    return MemoryStore(settings.database_path)


class CreateConversationRequest(BaseModel):
    title: str = Field(default="New conversation", max_length=120)


class ChatRequest(BaseModel):
    conversation_id: str | None = None
    message: str = Field(min_length=1, max_length=12000)
    model: str | None = None
    device_context: dict[str, Any] | None = None


class MemoryUpsertRequest(BaseModel):
    category: str = Field(default="notes")
    key: str = Field(min_length=1, max_length=64)
    value: str = Field(min_length=1, max_length=500)


class PreferenceUpdateRequest(BaseModel):
    values: dict[str, str]


@router.get("/health")
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "Ninja Android Backend",
        "assistant_name": settings.assistant_name,
        "gemini_configured": bool(settings.gemini_api_key),
        "auth_configured": bool(settings.backend_auth_token),
        "default_model": settings.default_model,
    }


@router.get("/models", dependencies=[Depends(require_auth)])
async def list_models() -> dict[str, Any]:
    return {"default": settings.default_model, "models": AVAILABLE_MODELS}


@router.get("/conversations", dependencies=[Depends(require_auth)])
async def list_conversations(store: MemoryStore = Depends(get_store)) -> dict[str, Any]:
    return {"conversations": store.list_conversations()}


@router.post("/conversations", dependencies=[Depends(require_auth)])
async def create_conversation(
    body: CreateConversationRequest,
    store: MemoryStore = Depends(get_store),
) -> dict[str, Any]:
    return store.create_conversation(body.title)


@router.get("/conversations/{conversation_id}/messages", dependencies=[Depends(require_auth)])
async def get_conversation_messages(
    conversation_id: str,
    limit: int = Query(default=100, ge=1, le=500),
    store: MemoryStore = Depends(get_store),
) -> dict[str, Any]:
    return {"conversation_id": conversation_id, "messages": store.get_messages(conversation_id, limit=limit)}


@router.post("/conversations/{conversation_id}/clear", dependencies=[Depends(require_auth)])
async def clear_conversation(
    conversation_id: str,
    store: MemoryStore = Depends(get_store),
) -> dict[str, Any]:
    store.clear_conversation(conversation_id)
    return {"ok": True, "conversation_id": conversation_id}


@router.delete("/conversations/{conversation_id}", dependencies=[Depends(require_auth)])
async def delete_conversation(
    conversation_id: str,
    store: MemoryStore = Depends(get_store),
) -> dict[str, Any]:
    deleted = store.delete_conversation(conversation_id)
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found.")
    return {"ok": True, "conversation_id": conversation_id}


@router.post("/chat", dependencies=[Depends(require_auth)])
async def chat(body: ChatRequest, store: MemoryStore = Depends(get_store)) -> dict[str, Any]:
    conv_id = body.conversation_id
    if not conv_id:
        created = store.create_conversation("New conversation")
        conv_id = created["id"]
    try:
        return await run_chat_turn(
            store=store,
            conversation_id=conv_id,
            user_message=body.message.strip(),
            model=body.model,
            device_context=body.device_context,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc


@router.get("/memory", dependencies=[Depends(require_auth)])
async def list_memory(
    q: str = Query(default=""),
    store: MemoryStore = Depends(get_store),
) -> dict[str, Any]:
    if q.strip():
        return {"categories": list(VALID_CATEGORIES), "match_text": store.search_memory(q.strip())}
    return {"categories": list(VALID_CATEGORIES), "entries": store.list_memory_entries()}


@router.post("/memory", dependencies=[Depends(require_auth)])
async def upsert_memory(
    body: MemoryUpsertRequest,
    store: MemoryStore = Depends(get_store),
) -> dict[str, Any]:
    try:
        entry = store.remember(key=body.key, value=body.value, category=body.category)
        return {"ok": True, "entry": entry}
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.delete("/memory/{category}/{key}", dependencies=[Depends(require_auth)])
async def delete_memory(
    category: str,
    key: str,
    store: MemoryStore = Depends(get_store),
) -> dict[str, Any]:
    removed = store.forget(key=key, category=category)
    if not removed:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Memory entry not found.")
    return {"ok": True}


@router.get("/preferences", dependencies=[Depends(require_auth)])
async def get_preferences(store: MemoryStore = Depends(get_store)) -> dict[str, Any]:
    return {"preferences": store.get_preferences()}


@router.put("/preferences", dependencies=[Depends(require_auth)])
async def update_preferences(
    body: PreferenceUpdateRequest,
    store: MemoryStore = Depends(get_store),
) -> dict[str, Any]:
    for key, val in body.values.items():
        if key and len(key) <= 64 and len(str(val)) <= 500:
            store.set_preference(key, str(val))
    return {"ok": True, "preferences": store.get_preferences()}


@router.websocket("/ws/chat")
async def websocket_chat(websocket: WebSocket, token: str | None = Query(default=None)):
    client_ip = websocket.client.host if websocket.client else "unknown"
    ok, reason = verify_ws_token(client_ip, token)
    if not ok:
        await websocket.close(code=1008, reason=reason or "Unauthorized")
        return

    await websocket.accept()
    store: MemoryStore = websocket.app.state.store
    try:
        while True:
            payload = await websocket.receive_json()
            message = str(payload.get("message") or "").strip()
            if not message:
                await websocket.send_json({"type": "error", "detail": "Message cannot be empty."})
                continue
            conv_id = payload.get("conversation_id") or store.create_conversation("New conversation")["id"]
            await websocket.send_json({"type": "status", "state": "thinking", "conversation_id": conv_id})
            try:
                result = await run_chat_turn(
                    store=store,
                    conversation_id=conv_id,
                    user_message=message,
                    model=payload.get("model"),
                    device_context=payload.get("device_context"),
                )
                await websocket.send_json({"type": "response", **result})
            except Exception as exc:
                await websocket.send_json({"type": "error", "detail": str(exc)})
    except WebSocketDisconnect:
        return
