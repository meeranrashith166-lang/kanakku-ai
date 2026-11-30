# 🎙️ Kanakku AI (கணக்கு AI)

> **Scaler × Wispr Flow Hackathon ("India Runs on Voice") — Small Business Track**  
> *"சொல்லுங்க, கணக்கு தானா ஏறும்"* — Just speak, your accounts & measurements update automatically.

Kanakku AI is a mobile-first, voice-first progressive web app (PWA) and Capacitor Android app designed for Indian micro-businesses—tailors, kirana stores, street vendors, and tea stalls. Shopkeepers record daily sales, expenses, wholesale dealer balances (*baaqi*), and customer stitching measurements hands-free in **Tamil, Hindi, Telugu, Kannada, Malayalam, English**, and mixed dialects.

---

## ✨ Core Features

- **Wispr Flow + Dual-Mode Voice Input:** Captures 16 kHz mono PCM WAV audio for the Wispr Flow Voice Interface API (`platform-api.wisprflow.ai/api/v1/dash/api` + `warmup_dash`), paired with live browser Web Speech fallback and regional neural TTS spoken confirmations (`edge-tts`).
- **Trade-Specific Modes (`Tailor`, `Kirana`, `Tea Stall`, `General`):**
  - **Tailor Mode:** Dictate customer body measurements hands-free (*"ராஜா சட்டை - தோல் 16, மார்பு 38, கை 24, நீளம் 28, கூலி 600, அட்வான்ஸ் 200"*), schedule delivery dates, recall past measurements by voice, and collect balances.
- **Multi-Intent Sales & Expense Ledger:** Log multiple sales and expenses in a single sentence with Cash / UPI / Credit tags and 1-phrase voice Undo / Amount Correction.
- **Dealer / Supplier Ledger (`Baaqi`) + Bill OCR:** Scan wholesale bills via camera or voice, log partial supplier payments, and query pending dues aloud.
- **Two-Way Tourist Voice Translator + UPI QR:** Auto-detects visitor speech, translates and speaks aloud to the shopkeeper, auto-opens reply mic, and generates an instant dynamic UPI payment QR code.
- **Multi-Tenant Security & Portable Backups:** Per-shop `shop_id` isolation, Fernet encryption for PII/measurements at rest, 200k-round PBKDF2 PIN + 6-digit recovery codes, encrypted `.kanakku` backup export/restore, proxy-aware rate limiting, and EICAR/magic-byte upload filtering.

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| **Frontend / Mobile** | React 18, Vite, Tailwind CSS, Recharts, `qrcode`, Capacitor Android (`com.kanakkuai.app`) |
| **Backend** | Python FastAPI, Uvicorn |
| **Database** | PostgreSQL (`DATABASE_URL` via `psycopg`) or local SQLite (`kanakku.db`) |
| **Speech-to-Text** | 3-Tier Voice Pipeline: Wispr Flow API (`16kHz` WAV) → Gemini Multimodal Audio fallback → Browser Web Speech API (zero-key ready) |
| **Text-to-Speech** | Neural `edge-tts` MP3 synthesis + browser `speechSynthesis` fallback |
| **AI NLU & Vision** | Google Gemini 9-model cascade (`google-generativeai`) + offline rule fallback |

---

## 🔑 Environment Variables & API Keys

Copy `.env.example` to `.env` before running locally or via Docker Compose (`docker compose up` automatically loads `.env` if present, and also starts cleanly with defaults on a fresh clone).

| Variable | Required? | Default / Example | Purpose & How to Get |
| :--- | :---: | :--- | :--- |
| `GEMINI_API_KEY` | **Required** (for AI NLU/OCR) | `AIza...` / `AQ...` | Powers intent parsing, bill photo scanning, translation & advisor. Get free at [Google AI Studio](https://aistudio.google.com/) → **Get API key**. |
| `WISPR_FLOW_API_KEY` | **Required** (for Wispr Flow STT) | `fl-...` | Authenticates Wispr Flow speech transcription (`dash/api`, `warmup_dash`). Generate at [Wispr Flow Platform](https://platform.wisprflow.ai/) → **API Keys**. *(Without it, falls back to Chrome Web Speech / offline rule parser.)* |
| `KANAKKU_DEVICE_KEY` | **Cloud Recommended** | 44-char Fernet key | Master key for encrypting PII & signing sessions across restarts. Auto-generated to `.device_key` locally if omitted. Generate via:<br>`python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"` |
| `DATABASE_URL` | **Cloud Recommended** | `postgresql://user:pass@host/db?sslmode=require` | Connects to managed PostgreSQL (e.g. [Neon](https://neon.tech/) or [Supabase](https://supabase.com/)). Leave empty for local SQLite. |
| `ALLOWED_ORIGINS` | Optional | `http://localhost:8000,capacitor://localhost,https://localhost` | Comma-separated CORS allowlist (set to your live HTTPS URL in production). |
| `GEMINI_MODEL` | Optional | `gemini-3.7-flash` | Primary Gemini model at the front of the failover cascade. |
| `GEMINI_MODELS` | Optional | `gemini-3.7-flash,gemini-3.5-flash-lite,...` | Comma-separated ordered Gemini fallback list. |
| `DATABASE_PATH` | Optional | `backend/kanakku.db` *(Docker: `/app/data/kanakku.db`)* | SQLite file path when `DATABASE_URL` is unset. |
| `DEVICE_KEY_PATH` | Optional | `backend/.device_key` *(Docker: `/app/data/.device_key`)* | File path for auto-generated local Fernet key. |
| `VITE_API_URL` | Optional (APK Build) | `https://your-app.onrender.com` | Optional build-time API URL for Android APK *(or set live inside the app under **Shield 🛡️ → Cloud Backend URL**)*. |

---

## 🐳 Run With Docker Compose (Fresh Clone)

```bash
git clone <YOUR_PUBLIC_REPO_URL>
cd "Kanakku AI"

# Optional: add your API keys so AI & Wispr Flow features are active
cp .env.example .env

# Build and start backend + built React PWA on port 8000
docker compose up --build
```

Open **`http://localhost:8000`** (health check: `http://localhost:8000/health`).

---

## 💻 Local Setup (Without Docker)

1. **Install backend dependencies:**
   ```powershell
   pip install -r requirements.txt
   ```

2. **Build the frontend:**
   ```powershell
   cd frontend
   npm install
   npm run build
   cd ..
   ```

3. **Configure environment variables:**
   Copy `.env.example` to `.env` and fill in `GEMINI_API_KEY` and `WISPR_FLOW_API_KEY`.

4. **Run the application:**
   ```powershell
   uvicorn backend.main:app --reload --host 0.0.0.0 --port 8000
   ```
   Open **`http://localhost:8000`** in Chrome and allow microphone access.

---

## 📁 Project Structure

```text
Kanakku AI/
├── .env.example
├── .gitignore
├── .dockerignore
├── Dockerfile               # Multi-stage Node 22 + Python 3.11 production image
├── docker-compose.yml       # Single-command `docker compose up` with persistent /app/data volume
├── render.yaml              # Render Blueprint deployment config
├── requirements.txt
├── backend/
│   ├── main.py              # FastAPI entry point, CSP/security headers, rate limit & static serving
│   ├── config.py            # Env config, Gemini model cascade, languages & business modes
│   ├── database.py          # Dual-engine SQLite/PostgreSQL multi-tenant schema & backup/restore
│   ├── routers/
│   │   ├── auth.py          # /api/auth (register, PIN login, 6-digit recovery reset, .kanakku backup/restore)
│   │   ├── voice.py         # /api/voice (/process, /process-audio, /tourist-translate, /scan-bill, /tts)
│   │   ├── profile.py       # /api/profile
│   │   ├── tailor.py        # /api/tailor/orders & measurement recall
│   │   ├── sales.py         # /api/sales
│   │   ├── dealers.py       # /api/dealers
│   │   ├── expenses.py      # /api/expenses
│   │   ├── analytics.py     # /api/analytics/dashboard, /advisor, /briefing, /trends
│   │   └── chat.py          # /api/chat/history
│   └── services/
│       ├── wispr_flow.py    # Wispr Flow REST transcription & warmup integration
│       ├── ai_engine.py     # Gemini 9-model failover, dialect rules, bill OCR & translator
│       ├── security.py      # Fernet encryption, PBKDF2 PIN/recovery hashing, HMAC tokens & upload defense
│       └── tts_service.py   # Neural MP3 TTS via edge-tts
└── frontend/
    ├── android/             # Capacitor Android project (com.kanakkuai.app)
    └── src/
        ├── App.jsx
        ├── hooks/           # useVoiceRecognition.js (16kHz WAV encoder), useTextToSpeech.js
        ├── services/api.js  # Axios client with session lock & configurable APK Cloud URL
        ├── utils/deviceVault.js
        └── components/      # SimpleAuthLock, VaultSettingsModal, ChatWindow, TailorOrders,
                             # SalesLog, DealerTracker, ExpenseTracker, Dashboard, TranslationMode
```
