"""
app/memory/store.py — SQLite persistence for MARK LVIII Android backend.

Preserves the exact 6-category long-term memory design, PROMPT_CORE_CHARS=900,
PROMPT_INDEX_CHARS=420, PROMPT_MAX_PER_CATEGORY=6, MAX_VALUE_LENGTH=380, and
lexical recall scorer from MARK LVIII's memory/memory_manager.py, while adding
WAL-mode SQLite storage for conversations, messages, reminders, and preferences.
"""
from __future__ import annotations

import re
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

VALID_CATEGORIES = ("identity", "preferences", "projects", "relationships", "wishes", "notes")
_IDENTITY_FIELDS = ("name", "age", "birthday", "city", "job", "language", "school", "nationality")
_CATEGORY_LABELS = {
    "preferences": "Preferences",
    "projects": "Active projects / goals",
    "relationships": "People in their life",
    "wishes": "Wishes / plans",
    "notes": "Notes",
}

MAX_VALUE_LENGTH = 380
PROMPT_CORE_CHARS = 900
PROMPT_INDEX_CHARS = 420
PROMPT_MAX_PER_CATEGORY = 6
SESSION_MAX = 3


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _today() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def _pretty(key: str) -> str:
    return key.replace("_", " ").strip()


def _truncate(val: str) -> str:
    text = str(val or "").strip()
    if len(text) > MAX_VALUE_LENGTH:
        return text[:MAX_VALUE_LENGTH].rstrip() + "..."
    return text


class MemoryStore:
    """Thread-safe SQLite store for conversations, messages, memory, and preferences."""

    def __init__(self, db_path: Path):
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._init_schema()

    @contextmanager
    def _conn(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(str(self.db_path), timeout=15.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA foreign_keys=ON")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def _init_schema(self) -> None:
        with self._lock, self._conn() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS conversations (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS messages (
                    id TEXT PRIMARY KEY,
                    conversation_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    model TEXT,
                    tool_events_json TEXT,
                    action_requests_json TEXT,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_messages_conv_created
                    ON messages(conversation_id, created_at);

                CREATE TABLE IF NOT EXISTS memory_entries (
                    category TEXT NOT NULL,
                    mem_key TEXT NOT NULL,
                    value TEXT NOT NULL,
                    updated TEXT NOT NULL,
                    PRIMARY KEY (category, mem_key)
                );

                CREATE TABLE IF NOT EXISTS session_summaries (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    date TEXT NOT NULL,
                    summary TEXT NOT NULL,
                    language TEXT NOT NULL DEFAULT ''
                );

                CREATE TABLE IF NOT EXISTS preferences (
                    pref_key TEXT PRIMARY KEY,
                    pref_value TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS reminders (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    rule_json TEXT NOT NULL,
                    next_fire_iso TEXT,
                    created_at TEXT NOT NULL,
                    completed INTEGER NOT NULL DEFAULT 0
                );
                """
            )

    # ── Conversations & messages ──────────────────────────────────────────────

    def create_conversation(self, title: str = "New conversation", conv_id: str | None = None) -> dict[str, Any]:
        cid = conv_id or str(uuid.uuid4())
        now = _now_iso()
        clean_title = (title or "New conversation").strip()[:120]
        with self._lock, self._conn() as conn:
            conn.execute(
                "INSERT OR IGNORE INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)",
                (cid, clean_title, now, now),
            )
            row = conn.execute("SELECT * FROM conversations WHERE id = ?", (cid,)).fetchone()
        return dict(row) if row else {"id": cid, "title": clean_title, "created_at": now, "updated_at": now}

    def list_conversations(self) -> list[dict[str, Any]]:
        with self._lock, self._conn() as conn:
            rows = conn.execute(
                """
                SELECT c.id, c.title, c.created_at, c.updated_at,
                       COUNT(m.id) AS message_count
                FROM conversations c
                LEFT JOIN messages m ON m.conversation_id = c.id
                GROUP BY c.id
                ORDER BY c.updated_at DESC
                """
            ).fetchall()
        return [dict(r) for r in rows]

    def get_messages(self, conversation_id: str, limit: int = 80) -> list[dict[str, Any]]:
        with self._lock, self._conn() as conn:
            rows = conn.execute(
                """
                SELECT id, conversation_id, role, content, model,
                       tool_events_json, action_requests_json, created_at
                FROM messages
                WHERE conversation_id = ?
                ORDER BY created_at ASC
                LIMIT ?
                """,
                (conversation_id, max(1, min(500, limit))),
            ).fetchall()
        return [dict(r) for r in rows]

    def add_message(
        self,
        conversation_id: str,
        role: str,
        content: str,
        model: str | None = None,
        tool_events_json: str | None = None,
        action_requests_json: str | None = None,
    ) -> dict[str, Any]:
        mid = str(uuid.uuid4())
        now = _now_iso()
        with self._lock, self._conn() as conn:
            exists = conn.execute("SELECT id, title FROM conversations WHERE id = ?", (conversation_id,)).fetchone()
            if not exists:
                auto_title = (content[:48] + "...") if len(content) > 48 else (content or "New conversation")
                conn.execute(
                    "INSERT INTO conversations (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)",
                    (conversation_id, auto_title if role == "user" else "New conversation", now, now),
                )
            elif exists["title"] == "New conversation" and role == "user" and content.strip():
                auto_title = (content.strip()[:48] + "...") if len(content.strip()) > 48 else content.strip()
                conn.execute(
                    "UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?",
                    (auto_title, now, conversation_id),
                )
            else:
                conn.execute("UPDATE conversations SET updated_at = ? WHERE id = ?", (now, conversation_id))

            conn.execute(
                """
                INSERT INTO messages (id, conversation_id, role, content, model, tool_events_json, action_requests_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (mid, conversation_id, role, content, model, tool_events_json, action_requests_json, now),
            )
        return {
            "id": mid,
            "conversation_id": conversation_id,
            "role": role,
            "content": content,
            "model": model,
            "created_at": now,
        }

    def clear_conversation(self, conversation_id: str) -> bool:
        with self._lock, self._conn() as conn:
            cur = conn.execute("DELETE FROM messages WHERE conversation_id = ?", (conversation_id,))
            conn.execute("UPDATE conversations SET updated_at = ? WHERE id = ?", (_now_iso(), conversation_id))
            return cur.rowcount >= 0

    def delete_conversation(self, conversation_id: str) -> bool:
        with self._lock, self._conn() as conn:
            cur = conn.execute("DELETE FROM conversations WHERE id = ?", (conversation_id,))
            return cur.rowcount > 0

    # ── 6-Category Persistent Memory ──────────────────────────────────────────

    def remember(self, key: str, value: str, category: str = "notes") -> dict[str, str]:
        cat = category.strip().lower() if category else "notes"
        if cat not in VALID_CATEGORIES:
            cat = "notes"
        clean_key = re.sub(r"[^a-z0-9_]+", "_", str(key or "").strip().lower()).strip("_")[:64]
        if not clean_key:
            raise ValueError("Memory key cannot be empty.")
        clean_val = _truncate(value)
        if not clean_val:
            raise ValueError("Memory value cannot be empty.")
        updated = _today()
        with self._lock, self._conn() as conn:
            conn.execute(
                """
                INSERT INTO memory_entries (category, mem_key, value, updated)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(category, mem_key)
                DO UPDATE SET value = excluded.value, updated = excluded.updated
                """,
                (cat, clean_key, clean_val, updated),
            )
        return {"category": cat, "key": clean_key, "value": clean_val, "updated": updated}

    def forget(self, key: str, category: str = "notes") -> bool:
        clean_key = re.sub(r"[^a-z0-9_]+", "_", str(key or "").strip().lower()).strip("_")
        with self._lock, self._conn() as conn:
            cur = conn.execute(
                "DELETE FROM memory_entries WHERE category = ? AND mem_key = ?",
                (category.strip().lower(), clean_key),
            )
            return cur.rowcount > 0

    def load_memory_dict(self) -> dict[str, dict[str, dict[str, str]]]:
        data: dict[str, dict[str, dict[str, str]]] = {c: {} for c in VALID_CATEGORIES}
        with self._lock, self._conn() as conn:
            rows = conn.execute("SELECT category, mem_key, value, updated FROM memory_entries").fetchall()
        for r in rows:
            cat = r["category"] if r["category"] in data else "notes"
            data[cat][r["mem_key"]] = {"value": r["value"], "updated": r["updated"]}
        return data

    def list_memory_entries(self) -> list[dict[str, str]]:
        with self._lock, self._conn() as conn:
            rows = conn.execute(
                "SELECT category, mem_key AS key, value, updated FROM memory_entries ORDER BY updated DESC, mem_key ASC"
            ).fetchall()
        return [dict(r) for r in rows]

    def search_memory(self, query: str, limit: int = 8) -> str:
        """Lexical relevance recall — fast, zero-embedding lookup."""
        memory = self.load_memory_dict()
        words = [w for w in re.split(r"[^\w]+", (query or "").lower()) if len(w) > 1]
        scored: list[tuple[int, str, str, str]] = []
        for cat, items in memory.items():
            for key, entry in items.items():
                val = entry["value"]
                if not words:
                    scored.append((1, cat, key, val))
                    continue
                hay_key = _pretty(key).lower()
                hay_val = val.lower()
                score = 0
                for w in words:
                    if w == hay_key:
                        score += 10
                    elif w in hay_key:
                        score += 6
                    if w in hay_val:
                        score += 3
                    if w in cat:
                        score += 1
                if score > 0:
                    scored.append((score, cat, key, val))
        if not scored:
            return f"Nothing stored about '{query}'." if query else "I have not stored anything about this person yet."
        scored.sort(key=lambda r: (-r[0], r[2]))
        lines = [f"{cat}/{_pretty(key)}: {val}" for _s, cat, key, val in scored[: max(1, limit)]]
        head = f"Stored facts matching '{query}':" if query else "Everything currently stored:"
        more = f"\n(+{len(scored) - len(lines)} more -- search with a narrower keyword)" if len(scored) > len(lines) else ""
        return head + "\n" + "\n".join(lines) + more

    def format_memory_for_prompt(self) -> str:
        """Build the budgeted prompt block: identity + recent core + overflow key index."""
        memory = self.load_memory_dict()
        core_lines: list[str] = []

        identity = memory.get("identity", {})
        for field in _IDENTITY_FIELDS:
            entry = identity.get(field)
            if not entry or not entry["value"]:
                continue
            val = entry["value"]
            if field == "language":
                core_lines.append(
                    f"Has spoken to you in: {val} (observation only -- always answer in the language of their CURRENT message)"
                )
            else:
                core_lines.append(f"{field.title()}: {val}")
        for key, entry in identity.items():
            if key not in _IDENTITY_FIELDS and entry["value"]:
                core_lines.append(f"{_pretty(key).title()}: {entry['value']}")

        rest: list[tuple[str, str, str, str]] = []
        for cat in _CATEGORY_LABELS:
            for key, entry in memory.get(cat, {}).items():
                if entry["value"]:
                    rest.append((entry["updated"] or "0000-00-00", cat, key, entry["value"]))
        rest.sort(key=lambda t: t[0], reverse=True)

        used = sum(len(line) + 1 for line in core_lines)
        shown: dict[str, list[str]] = {}
        overflow: dict[str, list[str]] = {}
        per_cat_used: dict[str, int] = {}

        for _updated, cat, key, val in rest:
            line = f"  - {_pretty(key).title()}: {val}"
            if per_cat_used.get(cat, 0) < PROMPT_MAX_PER_CATEGORY and used + len(line) + 1 <= PROMPT_CORE_CHARS:
                shown.setdefault(cat, []).append(line)
                per_cat_used[cat] = per_cat_used.get(cat, 0) + 1
                used += len(line) + 1
            else:
                overflow.setdefault(cat, []).append(_pretty(key))

        indexed: list[str] = []
        if overflow:
            cats = [c for c in _CATEGORY_LABELS if overflow.get(c)]
            cursor = {c: 0 for c in cats}
            while cats:
                for cat in list(cats):
                    i = cursor[cat]
                    if i >= len(overflow[cat]):
                        cats.remove(cat)
                        continue
                    indexed.append(overflow[cat][i])
                    cursor[cat] = i + 1

        for cat, label in _CATEGORY_LABELS.items():
            if shown.get(cat):
                core_lines.append("")
                core_lines.append(f"{label}:")
                core_lines.extend(shown[cat])

        if not core_lines and not indexed:
            return ""

        out = ["[WHAT YOU KNOW ABOUT THIS PERSON -- use naturally, never recite like a list]", *core_lines]
        if indexed:
            budget = PROMPT_INDEX_CHARS
            names: list[str] = []
            for name in indexed:
                if budget - len(name) - 2 < 0:
                    break
                names.append(name)
                budget -= len(name) + 2
            if names:
                out.append("")
                out.append("[ALSO REMEMBERED -- call recall_memory with a keyword before saying you do not know]")
                suffix = f" (+{len(indexed) - len(names)} more)" if len(indexed) > len(names) else ""
                out.append(", ".join(names) + suffix)
        return "\n".join(out) + "\n"

    # ── Session summaries ─────────────────────────────────────────────────────

    def save_session_summary(self, summary: str, language: str = "") -> None:
        text = (summary or "").strip()[:280]
        if not text:
            return
        with self._lock, self._conn() as conn:
            conn.execute(
                "INSERT INTO session_summaries (date, summary, language) VALUES (?, ?, ?)",
                (_today(), text, language),
            )
            conn.execute(
                """
                DELETE FROM session_summaries
                WHERE id NOT IN (SELECT id FROM session_summaries ORDER BY id DESC LIMIT ?)
                """,
                (SESSION_MAX,),
            )

    def pop_last_session(self) -> dict[str, Any] | None:
        with self._lock, self._conn() as conn:
            row = conn.execute("SELECT id, date, summary, language FROM session_summaries ORDER BY id DESC LIMIT 1").fetchone()
            if not row:
                return None
            conn.execute("DELETE FROM session_summaries WHERE id = ?", (row["id"],))
            return {"date": row["date"], "summary": row["summary"], "language": row["language"]}

    # ── Preferences ───────────────────────────────────────────────────────────

    def get_preferences(self) -> dict[str, str]:
        with self._lock, self._conn() as conn:
            rows = conn.execute("SELECT pref_key, pref_value FROM preferences").fetchall()
        return {r["pref_key"]: r["pref_value"] for r in rows}

    def set_preference(self, key: str, value: str) -> None:
        with self._lock, self._conn() as conn:
            conn.execute(
                """
                INSERT INTO preferences (pref_key, pref_value, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(pref_key)
                DO UPDATE SET pref_value = excluded.pref_value, updated_at = excluded.updated_at
                """,
                (key, str(value), _now_iso()),
            )
