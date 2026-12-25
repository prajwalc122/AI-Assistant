# MARK LVIII — Android AI Assistant & FastAPI Backend

> **Attribution & License Notice**: Original **MARK LVIII (58)** desktop assistant by **FatihMakes**, licensed under **CC BY-NC 4.0** (non-commercial with attribution). Retain the original license notice when redistributing or modifying.

This repository converts **MARK LVIII** from a desktop PyQt6/asyncio application into:
1. **`backend/`** — A standalone, cloud-deployable **Python FastAPI** server containing MARK LVIII's refactored Gemini cooldown ladder, `outcome.py` honesty protocol, `untrusted()` prompt-injection guard, 6-category SQLite persistent memory (`PROMPT_CORE_CHARS=900`, `PROMPT_INDEX_CHARS=420`), MET Norway weather tool, SSRF-guarded page fetcher, `ddgs` web search, and typed Android intent bridge.
2. **`android/`** — A native **Kotlin + Jetpack Compose + Material 3 + Room + DataStore + OkHttp** Android Studio project that runs independently on smartphones without keeping a laptop online.

**Security guarantee**: `GEMINI_API_KEY` stays strictly in the backend server's environment variables. It is **never** bundled into the Android APK.

---

## Project Structure

```
MARK-LVIII-ANDROID/
├── android/
│   ├── settings.gradle.kts
│   ├── build.gradle.kts
│   ├── gradle.properties
│   ├── gradle/libs.versions.toml
│   └── app/
│       ├── build.gradle.kts
│       ├── proguard-rules.pro
│       └── src/main/
│           ├── AndroidManifest.xml
│           ├── res/
│           └── java/com/marklviii/assistant/
│               ├── MarkApplication.kt
│               ├── MainActivity.kt
│               ├── data/local/AppDatabase.kt
│               ├── data/preferences/UserPreferences.kt
│               ├── data/remote/MarkApiClient.kt
│               ├── data/repository/AssistantRepository.kt
│               ├── voice/SpeechInputManager.kt
│               ├── voice/TtsManager.kt
│               ├── device/AndroidActionExecutor.kt
│               └── ui/
│                   ├── AssistantViewModel.kt
│                   ├── theme/Theme.kt
│                   ├── components/ArcCoreOrb.kt
│                   └── screens/{Chat,History,Memory,Settings}Screen.kt
├── backend/
│   ├── requirements.txt
│   ├── Dockerfile
│   ├── render.yaml
│   ├── .env.example
│   └── app/
│       ├── main.py
│       ├── api/routes.py
│       ├── core/{config,outcome,security,routines_rules,prompt,gemini_engine}.py
│       ├── memory/store.py
│       └── tools/{weather,fetch_page,web_search,android_actions,registry}.py
├── .env.example
└── README.md
```

---

## Step-by-Step Backend Setup & Deployment

### Local Development

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
# Edit .env: set GEMINI_API_KEY and generate BACKEND_AUTH_TOKEN:
# python3 -c "import secrets; print(secrets.token_urlsafe(32))"
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Verify health endpoint:
```bash
curl http://127.0.0.1:8000/api/health
```

### Deploy Independently to the Cloud (Docker / Render / Fly.io)

1. Push `backend/` to a Git repository (never commit `.env`).
2. Deploy using the included `backend/render.yaml` or `backend/Dockerfile`.
3. Set environment secrets in your host dashboard:
   - `GEMINI_API_KEY` (required)
   - `BACKEND_AUTH_TOKEN` (required random token)
   - `ALLOWED_ORIGINS` (restrict in production)
4. Copy the public **HTTPS** URL (e.g. `https://mark-lviii-backend.onrender.com`).

---

## Build the Android APK (Android Studio / Gradle)

> **Build honesty note**: This repository was generated in a web/Node container without JDK 17, Android SDK 35, or Gradle installed. **No APK binary was compiled inside that container.** Build the APK locally using the commands below.

### Debug APK (for direct smartphone installation)

1. Install **Android Studio Ladybug (2024.2+)** with **Android SDK 35** and **JDK 17**.
2. Open `MARK-LVIII-ANDROID/android/` in Android Studio and let Gradle sync.
3. Build via menu: **Build → Build Bundle(s) / APK(s) → Build APK(s)**, or from terminal:
   ```bash
   cd MARK-LVIII-ANDROID/android
   ./gradlew assembleDebug
   ```
   (If the Gradle wrapper script is not yet initialized locally, open once in Android Studio or run `gradle wrapper`.)
4. Locate output: `android/app/build/outputs/apk/debug/app-debug.apk`.
5. Install on a USB-connected phone with USB Debugging enabled:
   ```bash
   adb install -r app/build/outputs/apk/debug/app-debug.apk
   ```

### Release APK (signed for distribution)

1. Generate a keystore once:
   ```bash
   keytool -genkey -v -keystore mark-lviii-release.jks -keyalg RSA -keysize 2048 -validity 10000 -alias marklviii
   ```
2. Configure signing in **Build → Generate Signed App Bundle / APK** inside Android Studio (or add a `signingConfigs` block backed by environment variables).
3. Run:
   ```bash
   ./gradlew assembleRelease
   ```
4. Output: `android/app/build/outputs/apk/release/app-release.apk`.

### First Launch on Smartphone

1. Open **Settings** tab in the app.
2. Enter your deployed HTTPS backend URL (e.g. `https://your-service.onrender.com`).
3. Enter your matching `BACKEND_AUTH_TOKEN`.
4. Tap **Test Backend** to confirm `Connected — Gemini configured`.
5. Tap **Save Settings**.

*(Note: Android blocks plain `http://` traffic by default via `usesCleartextTraffic="false"`. For local testing against an emulator or LAN IP, use an HTTPS tunnel like Cloudflare Tunnel or add a debug-only `network_security_config.xml`.)*

---

## Verification Checklist & Honest Status

| Check | Status | Notes |
|---|---|---|
| Python backend syntax (`python3 -m py_compile`) | Run in container | Verified for all `.py` files under `backend/app/` |
| Kotlin / Gradle APK compile | Requires Android Studio / SDK 35 | Not run in web container (no JDK/Android SDK) |
| Physical device voice / TTS / Intent test | Requires Android smartphone | Verify mic permission, `SpeechRecognizer`, `TextToSpeech`, and `open_app` / `set_alarm` intents |
| Gemini API round-trip | Requires your `GEMINI_API_KEY` | Configure in `backend/.env` or cloud host secrets |

---

## Troubleshooting

- **`Unreachable` on Test Backend**: Ensure the URL uses `https://`, has no trailing slash, and the cloud host is awake.
- **`401 Unauthorized`**: Confirm the app's **Backend Bearer Auth Token** matches `BACKEND_AUTH_TOKEN` on the server exactly.
- **`502 GEMINI_API_KEY is not configured`**: Add `GEMINI_API_KEY` in the backend environment and restart the server.
- **Voice input says service unavailable**: Install/enable Google Speech Services on the Android device.
- **App launch fails (`open_app`)**: Android 11+ restricts package visibility; the manifest declares `MAIN`/`LAUNCHER` queries, and exact launcher names work best.
