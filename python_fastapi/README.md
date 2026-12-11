# VaaniDial — Python FastAPI + Exotel + Gemini Live (Hindi Voice)

Automated outbound calling server built with FastAPI, Google Sheets (`Raw_Leads` & `Interested_Leads`), Exotel Telephony API, and Gemini Live API (`gemini-4-live`) in natural Hindi voice.

## Features Implemented
1. **Row-by-row Google Sheets reader (`Raw_Leads`)**: Fetches only rows where `Status` is empty (`Name`, `Phone`, `Status`).
2. **Exotel + Gemini Live Hindi Audio Bridge**: Connects Exotel Voicebot bidirectional WebSocket (`8kHz PCM16`) to Gemini Live API (`16kHz input / 24kHz output PCM16`) using pure-Python linear resampling.
3. **Post-Call Status Update**: Classifies every call and updates `Raw_Leads` column C with `Called`, `No Answer`, or `Not Interested`.
4. **Interested Leads Capture**: Appends interested callers to `Interested_Leads` with columns: `Name`, `Phone`, `Gender (Men/Women/Kids)`, `Interested Category`, `Date-Time`, `Notes`.
5. **Call Pacing**: Enforces a mandatory **30-second gap** between calls with 24/7 calling enabled.
6. **Error Handling & Logging**: Retries with exponential backoff (`tenacity`), per-lead fault isolation, and rotating file + console logs (`logs/vaanidial.log`).

## Quick Start
```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Place your Google Service Account JSON at service_account.json and fill .env
uvicorn main:app --host 0.0.0.0 --port 8000
```

## Endpoints
- `GET /health` — Server and campaign status
- `GET /leads/pending` — Preview blank-status rows from `Raw_Leads`
- `POST /campaign/start` — Start automated calling loop
- `POST /campaign/stop` — Stop automated calling loop
- `GET /campaign/status` — Live campaign metrics
- `POST /exotel/webhook` — Exotel terminal status callback
- `WS /exotel/media-stream` — Exotel Voicebot audio WebSocket endpoint
