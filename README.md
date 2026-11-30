<div align="center">

# 🎙️ Kanakku AI (கணக்கு AI)

### Voice-First AI Financial Companion, Tailor Ledger & Vernacular Trade Assistant

**"சொல்லுங்க, கணக்கு தானா ஏறும்"** — *Just speak in Tamil, Hindi, Telugu, Kannada, Malayalam, English, or mixed dialects; your sales, expenses, wholesale udhar, and tailor measurements update automatically.*

[![Scaler × Wispr Flow Hackathon](https://img.shields.io/badge/Scaler%20%C3%97%20Wispr%20Flow-India%20Runs%20on%20Voice-10b981?style=for-the-badge)](https://github.com/meeranrashith166-lang/kanakku-ai)
[![Docker Ready](https://img.shields.io/badge/Docker-One--Command%20Up-2496ED?style=for-the-badge&logo=docker&logoColor=white)](#-quick-start-with-docker-no-env-or-api-keys-required)
[![FastAPI](https://img.shields.io/badge/FastAPI-2.0.0-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://kanakku-ai.onrender.com/docs)
[![React PWA](https://img.shields.io/badge/React%2018-Vite%20PWA%20%2B%20Android-61DAFB?style=for-the-badge&logo=react&logoColor=black)](#%EF%B8%8F-tech-stack--architecture)

[🚀 Live Demo](https://kanakku-ai.onrender.com) · [📦 GitHub Repo](https://github.com/meeranrashith166-lang/kanakku-ai) · [📄 Pitch Deck (PDF)](./Kanakku_AI_Pitch_Deck_Latest.pdf) · [🎬 3-Min Demo Video](https://youtu.be/REPLACE_WITH_YOUR_DEMO_VIDEO_ID) · [📚 API Docs](https://kanakku-ai.onrender.com/docs)

</div>

---

## 🔗 Submission Links & Quick Access

| Resource | Link / Command | Notes |
|---|---|---|
| **GitHub Repository (Public)** | https://github.com/meeranrashith166-lang/kanakku-ai | Full source, Dockerfile, `docker-compose.yml`, `.env.example` |
| **Live Web App** | https://kanakku-ai.onrender.com | Hosted on Render + Neon PostgreSQL over HTTPS |
| **One-Command Docker Start** | `docker compose up --build` | Opens app directly at **`http://localhost:8000`** |
| **Pitch Deck (PDF)** | [Kanakku_AI_Pitch_Deck_Latest.pdf](./Kanakku_AI_Pitch_Deck_Latest.pdf) | Problem/solution, TAM, AI dependency fallbacks & GTM plan |
| **Demo Video (YouTube, ≤ 3 min)** | *[Insert YouTube Unlisted/Public URL before final form submit]* | Walkthrough of live voice bookkeeping, recordings vault, translator & exports |
| **API Health & Key Status** | `http://localhost:8000/health` · `http://localhost:8000/api/info` | Works without `.env`; reports `"key not set"` cleanly if AI keys omitted |

---

## ✨ Complete Features

### 1. 🎙️ Voice-First AI Ledger, Auto-Guided Setup & English Default
- **English Default + 9 Regional Languages:** Defaults cleanly to **English (`en`)** on fresh launch while supporting **Tamil (`ta`), Hindi (`hi`), Telugu (`te`), Kannada (`kn`), Malayalam (`ml`), Bengali (`bn`), Marathi (`mr`), Gujarati (`gu`)**, and natural Tanglish/Hinglish mixing.
- **Hands-Free Voice Registration & Login ([SimpleAuthLock.jsx](./frontend/src/components/SimpleAuthLock.jsx)):**
  - Starts speaking onboarding prompts immediately when the registration page opens and activates synchronous mic capture (`useVoiceRecognition.js`).
  - **Auto-Advances Between Fields:** Automatically focuses and switches voice capture from **Language → Shop/Owner Name → 10-Digit Mobile Number → UPI ID (or *"skip"*) → 4-Digit PIN** as each field is spoken, plus **`Speak PIN`** on login and voice input on Forgot PIN.
  - **Live Recording Indicator Banner:** Pulsing red status dot, animated equalizer bars, live `MM:SS` timer, real-time transcript preview, and clear permission guidance.
- **4 Specialized Trade Modes:** `Tailor Shop` (`tailor`), `Kirana / Grocery` (`kirana`), `Tea Stall / Food` (`tea_stall`), and `General Store` (`general`).
- **3-Tier Resilient STT Pipeline:**
  1. **Wispr Flow API** (`platform-api.wisprflow.ai/api/v1/dash/api` + `/warmup_dash` with 16 kHz mono PCM WAV audio)
  2. **Gemini Multimodal Audio Failover** across an ordered **9-model Gemini cascade**
  3. **Browser Web Speech API + Zero-Key Offline Rule Parser** (`_fallback_parse`), displaying clear non-blocking `"key not set"` banners in both UI and `/api/info` when `.env` / API keys are absent.
- **13 Structured Intents & Multi-Action Parsing:** `record_sale`, `record_expense`, `tailor_order`, `tailor_recall`, `dealer_credit`, `dealer_payment`, `check_balance`, `daily_summary`, `get_advice`, `business_setup`, `navigate_page`, `undo_last`, `correct_last`, and `general_chat`.
- **Smart Safety Rails & Neural Voices:** Targeted slot-filling (`missing_slots`), outlier confirmation (`needs_confirmation`), 1-sentence voice Undo/Correction, and **16 Microsoft Edge Neural Voices (`edge-tts`)** with instant unauthenticated browser TTS fallback (`useTextToSpeech.js`).

### 2. 🧭 Universal Voice Navigation & Global Floating Mic
- Speak anywhere in the app via the main Voice Chat or the persistent **floating mic button** across non-chat screens:
  - Navigate screens hands-free: *"Open tailor"*, *"Show sales"*, *"Go to dealers"*, *"Show expenses"*, *"Open dashboard"*, *"Show recordings"*, *"Open translator"*, *"Open vault"*, or *"Log out"*.
  - Trigger instant exports by voice: *"Download PDF report"*, *"Download Excel sheet"*, etc.

### 3. 🔒 Encrypted & Separated Voice Recordings Vault (`Logs`)
- **Encrypted at Rest:** Voice clips (`≤ 2 MB`) and transcripts from `/api/voice/process-audio` and `/api/voice/tourist-translate` are encrypted before DB persistence using **Fernet (`enc:` text & `encb:` audio blobs)**.
- **Categorized & Shop-Isolated:** Automatically tagged by intent category (`sales`, `tailor`, `dealers`, `expenses`, `translator`, `summary`, `general`) and strictly scoped by `shop_id`.
- **Simple Review UI ([RecordingsVault.jsx](./frontend/src/components/RecordingsVault.jsx)):** Filter by category chips, inspect clean `"You Spoke"` vs. `"Kanakku AI Saved / Replied"` cards, play authenticated audio streams, listen via TTS, or delete individual entries.

### 4. ✂️ Tailor Measurement Cards, Sales, Expenses & Udhar + Bill OCR
- **Tailor Mode ([TailorOrders.jsx](./frontend/src/components/TailorOrders.jsx)):** Capture and recall bilingual body measurements (`shoulder`, `chest`, `waist`, `hip`, `sleeve`, `length`, `neck`), garment types (`shirt`, `pant`, `blouse`, `churidar`, `saree_fall`), delivery due dates, advance payments, workflow status (`pending` → `stitched` → `delivered`), and auto-sync balances into sales.
- **Sales & Expense Ledgers ([SalesLog.jsx](./frontend/src/components/SalesLog.jsx), [ExpenseTracker.jsx](./frontend/src/components/ExpenseTracker.jsx)):** Track cash/UPI/credit sales by date and categorize expenses (`rent`, `electricity`, `stock`, `transport`, `salary`, `maintenance`, `misc`) with Recharts donut visualization.
- **Dealer *Baaqi* Tracker & Camera Bill Scanner ([DealerTracker.jsx](./frontend/src/components/DealerTracker.jsx)):** Track supplier credits/payments and scan paper wholesale bills (`POST /api/voice/scan-bill`) via Gemini Vision.

### 5. 🌍 Two-Way Tourist Mode Translator & Dynamic UPI QR Checkout
- **Auto-Detect Visitor Translator ([TranslationMode.jsx](./frontend/src/components/TranslationMode.jsx)):** Live bidirectional voice/text translation across English, French, Spanish, German, Japanese, Chinese, Arabic, Korean, and regional Indian languages with spoken neural playback.
- **Instant UPI QR Code:** Generates scannable UPI QR payment codes (`qrcode`) on the shopkeeper's phone and logs completed UPI sales in one tap.

### 6. 📊 Live Dashboard & 6-Format Instant Report Downloads
- **Analytics & AI Advisor ([Dashboard.jsx](./frontend/src/components/Dashboard.jsx)):** Real-time revenue, expense & profit KPIs, 7-day trend `AreaChart`, top items, dealer receivables, proactive `/api/analytics/briefing`, and personalized `/api/analytics/advisor`.
- **Download Anytime in 6 Formats ([ReportExportModal.jsx](./frontend/src/components/ReportExportModal.jsx)):** Zero-dependency stdlib exporter ([report_exporter.py](./backend/services/report_exporter.py)) generates **PDF** (`.pdf`), **Excel Workbook** (`.xlsx`), **CSV** (`.csv`), **Printable HTML** (`.html`), **Plain Text / WhatsApp** (`.txt`), and **JSON** (`.json`), filterable by period (`all`, `daily`, `weekly`, `monthly`, or custom dates) and ledger scope (`all`, `sales`, `expenses`, `dealers`, `tailor`), with spreadsheet formula-injection neutralization.

### 7. 🛡️ Persistent Auth, Multi-Tenancy, Portable Backups & Security
- **Login Gate & Persistent Session Until Logout:** 4-step registration (language → mobile/shop/trade → 4–6 digit PIN → 6-digit recovery code), optional biometric unlock flag, demo skip option on uninitialized instances, and `localStorage`-persisted 30-day HMAC-SHA256 tokens + active tab state across browser/app closes until explicit **Log Out**.
- **Portable `.kanakku` Encrypted Backups ([VaultSettingsModal.jsx](./frontend/src/components/VaultSettingsModal.jsx)):** Export and restore shop snapshots encrypted with passphrase-derived PBKDF2 + Fernet (`pbkv2:` / `enc:`).
- **Defense-in-Depth Controls:** Per-shop `shop_id` IDOR isolation, 200k-iteration PBKDF2-HMAC-SHA256 PIN/recovery hashing, HMAC blind-indexed mobile lookup, browser Web Crypto `AES-GCM` 256-bit local cache vault, proxy-aware brute-force lockout, sliding-window API rate limits (`180` req/min), EICAR & binary magic-byte upload checks (`10 MB` cap), parameterized SQL (`SQLite` & `PostgreSQL`), strict CORS, and OWASP security headers (`CSP`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `HSTS`).

---

## 🐳 Quick Start With Docker (No `.env` or API Keys Required)

Kanakku AI starts and opens its complete UI cleanly **without any `.env` file or secret API keys** (features needing external keys show clear `"key not set"` indicators and use offline fallbacks automatically):

```bash
git clone https://github.com/meeranrashith166-lang/kanakku-ai.git
cd kanakku-ai

# Start full web app (multi-stage React build + FastAPI backend) on port 8000
docker compose up --build
```

Then open **`http://localhost:8000`** in your browser.
*(Optional: copy `.env.example` to `.env` and add `GEMINI_API_KEY` / `WISPR_FLOW_API_KEY` to enable cloud LLM & Wispr Flow transcription.)*

---

## 🛠️ Tech Stack & Architecture

| Layer | Technology |
|---|---|
| **Frontend / Mobile** | React 18, Vite 8, Tailwind CSS, Recharts, `qrcode`, React Icons, Capacitor Android (`com.kanakkuai.app`) |
| **Backend API** | Python 3.11+, FastAPI 2.0, Uvicorn, Pydantic v2 |
| **Dual Storage** | PostgreSQL (`DATABASE_URL` via `psycopg`) for cloud SaaS **or** local SQLite (`kanakku.db`) with zero setup |
| **Speech Pipeline** | Wispr Flow API (`16 kHz` PCM WAV) → Gemini Audio cascade → Web Speech API + deterministic offline parser |
| **Neural TTS** | Microsoft Edge Neural Voices (`edge-tts`) + browser `speechSynthesis` fallback |
| **Security** | `cryptography` Fernet, PBKDF2-HMAC-SHA256, HMAC-SHA256 tokens, Web Crypto `AES-GCM` |

---

## 💻 Local Development (Without Docker)

```bash
# 1. Install Python dependencies
pip install -r requirements.txt

# 2. Build the React frontend
cd frontend
npm install
npm run build
cd ..

# 3. (Optional) Configure keys — works with or without .env
cp .env.example .env

# 4. Launch server on port 8000
uvicorn backend.main:app --reload --host 0.0.0.0 --port 8000
```

Open **`http://localhost:8000`** (interactive OpenAPI docs at `http://localhost:8000/docs`).

---

## 🔑 Environment Variables (`.env.example`)

| Variable | Required? | Default / Example | Purpose |
| :--- | :---: | :--- | :--- |
| `GEMINI_API_KEY` | Optional (NLU/OCR) | `your_gemini_api_key_here` | Gemini intent parsing, bill photo OCR, translator & business advisor |
| `WISPR_FLOW_API_KEY` | Optional (STT) | `your_wispr_flow_api_key_here` | Wispr Flow speech-to-text (`dash/api` & `warmup_dash`) |
| `KANAKKU_DEVICE_KEY` | Cloud Recommended | 44-char Fernet key | Master encryption & signing key *(auto-generated locally to `.device_key` if omitted)* |
| `DATABASE_URL` | Cloud Recommended | `postgresql://...` | Neon / PostgreSQL DSN *(defaults to local SQLite if empty)* |
| `ALLOWED_ORIGINS` | Optional | `http://localhost:8000,...` | Strict CORS allowlist |
| `PORT` | Optional | `8000` | Exposed server & `docker-compose.yml` port |

---

## 📁 Project Structure

```text
kanakku-ai/
├── .env.example                    # Placeholder env variables (zero secrets)
├── .gitignore & .dockerignore      # Keeps .env, .device_key, *.db, node_modules excluded
├── Dockerfile                      # Multi-stage Node 22 + Python 3.11 web container
├── docker-compose.yml              # Single-command `docker compose up` on port 8000
├── render.yaml                     # Render Blueprint deployment config
├── requirements.txt                # FastAPI, Cryptography, Edge-TTS, Psycopg, Google GenAI
├── Kanakku_AI_Pitch_Deck_Latest.pdf       # Competition Pitch Deck (Problem, Market, Dependencies, Launch Plan)
├── backend/
│   ├── main.py                     # FastAPI entry point, OWASP security headers, CORS, rate limiting & SPA serving
│   ├── config.py                   # Env config, key checks, 9-model Gemini cascade & 9 supported languages
│   ├── database.py                 # Dual-engine SQLite/Postgres multi-tenant schema, recordings & backups
│   ├── routers/
│   │   ├── auth.py                 # Register, PIN login, recovery reset, PIN change & .kanakku backup/restore
│   │   ├── voice.py                # /process, /process-audio, /translate, /tourist-translate, /tts, /scan-bill
│   │   ├── recordings.py           # Encrypted Recordings Vault CRUD + authenticated audio streaming
│   │   ├── tailor.py               # Tailor orders, measurement search & balance collection
│   │   ├── sales.py                # Sales CRUD & today's ledger
│   │   ├── dealers.py              # Dealer udhar accounts & transactions
│   │   ├── expenses.py             # Categorized expense tracking
│   │   ├── analytics.py            # Dashboard metrics, briefing, AI advisor, trends & 6-format export
│   │   ├── profile.py              # Shop & language profile API
│   │   └── chat.py                 # Encrypted chat history API
│   └── services/
│       ├── wispr_flow.py           # Wispr Flow REST transcription & warmup integration
│       ├── ai_engine.py            # Gemini cascade, voice navigation matcher, rule fallback & bill OCR
│       ├── report_exporter.py      # Zero-CVE stdlib exporter (PDF, XLSX, CSV, HTML, TXT, JSON)
│       ├── security.py             # Fernet text/bytes encryption, PBKDF2 hashing, HMAC tokens & upload defense
│       └── tts_service.py          # 16 neural voices via edge-tts
└── frontend/
    ├── android/                    # Capacitor Android wrapper (com.kanakkuai.app)
    └── src/
        ├── App.jsx                 # Persistent login gate, global floating voice nav & multi-page shell
        ├── hooks/                  # useVoiceRecognition.js (16 kHz WAV encoder), useTextToSpeech.js
        ├── services/api.js         # Axios API client with localStorage session persistence
        ├── utils/deviceVault.js    # Web Crypto AES-GCM 256-bit local cache vault
        └── components/             # ChatWindow, RecordingsVault, TailorOrders, SalesLog, DealerTracker,
                                    # ExpenseTracker, Dashboard, TranslationMode, ReportExportModal,
                                    # SimpleAuthLock, VaultSettingsModal
```
