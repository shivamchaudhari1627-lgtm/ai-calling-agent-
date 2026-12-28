<div align="center">

# VaaniDial

**Full-stack AI outbound & inbound voice calling platform for Indian teams.**  
Google Sheets lead sync · Plivo bidirectional PCM16 telephony · Hindi, English & Hinglish duplex voice · Automated WhatsApp & SMTP follow-ups.

![Node.js >=22](https://img.shields.io/badge/Node.js-%3E%3D22-0b0a09?style=flat-square&labelColor=1a1715&color=dec0a4)
![React 19](https://img.shields.io/badge/React-19-0b0a09?style=flat-square&labelColor=1a1715&color=dec0a4)
![Telephony: Plivo](https://img.shields.io/badge/Telephony-Plivo%20PCM16-0b0a09?style=flat-square&labelColor=1a1715&color=dec0a4)
![Voice AI: Gemini](https://img.shields.io/badge/Voice%20AI-Gemini%20%2F%20Gemma-0b0a09?style=flat-square&labelColor=1a1715&color=dec0a4)
![Branch: jassi's-branch](https://img.shields.io/badge/Branch-jassi's--branch-0b0a09?style=flat-square&labelColor=1a1715&color=c9a07e)

[Overview](#overview) · [Branch Highlights](#whats-new-on-jassis-branch) · [Architecture](#architecture) · [Quick Start](#quick-start) · [Plivo Setup](#plivo-setup-outbound--inbound) · [Environment](#environment-variables) · [Structure](#project-structure)

</div>

---

## Overview

VaaniDial connects directly to your existing **Google Sheet** via OAuth, verifies every row through strict **server-side compliance gates** before dialing, places natural full-duplex **Hindi, English, and Hinglish** calls over **Plivo**, handles **24/7 inbound bookings**, scores every lead (`0–100`, `Hot` / `Warm` / `Cold`), and writes transcripts, bookings, and **WhatsApp / Email** confirmations straight back.

### Core Capabilities

| Area | What It Does |
| --- | --- |
| **Google Sheets Sync** | OAuth-linked live lead sync, stale call-lock reconciliation, `RAW` formula-safe write-backs, and automatic logging to `Interested Customers`, `Customer Bookings`, `WhatsApp Logs`, and `Email Logs`. |
| **Dual-Mode Plivo Voice** | Provider-agnostic `TelephonyProvider` abstraction backed by Plivo Voice API + bidirectional PCM16 `<Stream>` WebSockets (`16 kHz` / `8 kHz` `audio/x-l16`), live barge-in (`clearAudio`), playback-synced hang-ups, and an in-browser live Voice Demo. |
| **Inbound Bookings** | Captures table reservations, clinic OPD appointments, and repeat orders 24/7, extracts slot intent from caller transcripts, and syncs confirmed records to Google Sheets. |
| **WhatsApp & SMTP Follow-Ups** | Automated post-call summaries and background broadcasts via QR-linked WhatsApp Web (`Baileys`), Meta Cloud API, Twilio WhatsApp, custom webhooks, or SMTP email relays. |
| **Scoring, Windows & ROI** | Qualifies every call with score, tier, sentiment, objections, and next best action; supports `Smart AI` vs `Sheet` queue order; tracks live INR costs & human-baseline savings with CSV export. |
| **Persistence & Fallback** | Workspace-scoped Cloud Firestore storage (`workspaces/{workspaceId}/...`) with automatic in-memory fallback for local development when GCP/Firebase credentials are absent. |

---

## What's New on `jassi's-branch`

- **Exotel → Plivo Telephony Migration:** Completely replaced legacy Exotel telephony with a clean, provider-agnostic adapter (`src/services/telephony/plivoProvider.ts`) and shared pure audio utilities (`src/utils/telephonyAudio.ts`).
- **Graceful Local Firestore Handling:** Added credential presence checks in `src/services/firestoreStore.ts` so local runs without GCP ADC fall back cleanly instead of throwing `NO_ADC_FOUND`.
- **Rebuilt Editorial Landing Experience:**
  - Persistent scroll-coupled **WebGL volumetric smoke shader** (`SmokeCloudCanvas.tsx`) that dissolves to calm obsidian across middle chapters and returns behind `#process`, `#demo`, and the finale.
  - **Lenis** smooth scrolling scoped strictly to the landing page (`wheelMultiplier: 0.6`, `touchMultiplier: 0.6`, disabled under `prefers-reduced-motion` and cleanly destroyed when entering the dashboard).
  - **`#problem` — Cooling Wire Chronograph:** Scroll-pinned 4-beat intent-decay canvas (`TimeDecayCanvas.tsx`) with a vertical flowing micro-dash particle stream (`OrganicFlowSpine`).
  - **`#system` — Dual-Track Tape Stage:** Scroll/click morphing canvas (`SystemFlowCanvas.tsx`) paired with an interactive full-duplex call transcript (`LiveCallStage.tsx`) featuring word-by-word luminance and barge-in overlap.
  - **`#compliance` — Pre-Flight Server Sieve:** Obsidian · Smoked Bronze · Warm Bone Ivory canvas sieve (`ComplianceSieveCanvas.tsx`) with live `Asia/Kolkata` window status and an 11-bar acoustic crest.
  - **`#industries` — Editorial Call Anthology:** Split-stage vertical index with voiced Hinglish/English quotes, post-call outcomes, and a reactive micro-dash wave envelope (`IndustryAnthology.tsx`).
- **Interactive 5-View Product Workspace (`#demo`):** Client-side miniature copy of the real dashboard (`Outbound`, `Inbound`, `Analytics`, `History`, `Voice & Guards`) with Smart AI queue sorting, inline row creation, real `+91` / DND / IST checks, live barge-in rescheduling, simulated inbound calls, live INR ROI math, and real voice presets (`Kore`, `Aoede`, `Zephyr`, `Puck`, `Charon`).

---

## Architecture

```mermaid
flowchart LR
  Sheet["Google Sheets (OAuth)"] --> Server["Express + WS Server (server.ts)"]
  UI["React 19 Dashboard & Landing"] <--> Server
  Server --> Gates["Server Guards (DND · IST · Cap · +91)"]
  Gates --> Plivo["Plivo Voice API & PCM16 Stream"]
  Plivo <--> Engine["Voice Engine (gemmaVoiceSession.ts)"]
  Engine <--> AI["Gemini / Gemma STT · LLM · TTS"]
  Engine --> Out["Outcomes: Sheet · WhatsApp · Email · Firestore"]
```

### Server-Side Safety & Security

- **Authenticated APIs:** Google OAuth `tokeninfo` audience checks (`aud`/`azp`), `ALLOWED_EMAILS` allowlist, and per-user in-memory rate limiting.
- **Pre-Dial Compliance Gates:** Strict `+91` / 10-digit normalization, DND column & spoken opt-out enforcement, configurable `09:00–21:00 IST` outbound window, and daily/concurrent call caps (`DAILY_CALL_LIMIT`, `MAX_CONCURRENT_CALLS`).
- **Telephony Hardening:** XML-escaped `<Stream>` responses, hard max duration cap (`MAX_CALL_DURATION_SECONDS`), idle silence timeout (`CALL_INACTIVITY_TIMEOUT_SECONDS`), and mandatory `?secret=` token check on `/ws/telephony-stream` upgrades.

---

## Quick Start

**Requirements:** Node.js `>=22`

1. **Clone & checkout this branch:**
   ```bash
   git clone -b "jassi's-branch" https://github.com/shivamchaudhari1627-lgtm/ai-calling-agent-.git
   cd ai-calling-agent-
   ```
2. **Install dependencies:**
   ```bash
   npm install
   ```
3. **Configure environment variables:**
   Copy `.env.example` to `.env` and fill in your Gemini, Plivo, and optional Firestore / WhatsApp / SMTP keys. Without GCP/Firebase credentials, the server automatically runs with in-memory storage for local testing.
4. **Start the development server (default port `3000`):**
   ```bash
   npm run dev
   ```
5. **Type-check & run unit tests:**
   ```bash
   npm run lint
   npx tsx --test "src/**/*.test.ts"
   ```
6. **Build & run in production:**
   ```bash
   npm run build
   npm start
   ```
7. **Health checks:**
   - `GET /healthz` → `200 {"status":"ok"}` (unauthenticated)
   - `GET /api/health` → operational diagnostics (detailed Plivo URLs require auth)

---

## Plivo Setup (Outbound & Inbound)

1. **WebSocket Secret (`PLIVO_WS_SECRET`):**  
   Generate a random secret (e.g. `openssl rand -hex 32`) and set `PLIVO_WS_SECRET`. Any upgrade request to `/ws/telephony-stream` without `?secret=<PLIVO_WS_SECRET>` is rejected with HTTP `401`.
2. **Outbound Calls:**  
   VaaniDial calls `POST https://api.plivo.com/v1/Account/{PLIVO_AUTH_ID}/Call/` automatically with:
   - `answer_url`: `https://<your-domain>/api/telephony/answer?...` (serves bidirectional PCM16 `<Stream>` XML with `extraHeaders` and `?secret=`)
   - `hangup_url`: `https://<your-domain>/api/telephony/webhook?token=...`
3. **Inbound Calls:**  
   In **Plivo Console → Voice → Applications**, configure the application linked to your Plivo number:
   - **Answer URL:** `https://<your-domain>/api/telephony/answer` (`POST`)
   - **Hangup URL:** `https://<your-domain>/api/telephony/webhook` (`POST`)

---

## Environment Variables

### Core, Auth & Telephony

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Yes (for AI) | — | Google Gemini API key for voice turns, STT, TTS, and post-call extraction. |
| `APP_URL` | Yes (for PSTN) | — | Public `https://` origin used for Plivo Answer XML & hangup webhooks. |
| `PORT` | No | `3000` | HTTP and WebSocket server listening port. |
| `NODE_ENV` | Prod: Yes | `development` | Set to `production` so Express serves `dist/`. |
| `PLIVO_WS_SECRET` | Yes (for PSTN) | — | Shared secret required as `?secret=` on `/ws/telephony-stream`. |
| `PLIVO_AUTH_ID` | Telephony | — | Plivo Auth ID (starts with `MA` or `SA`). |
| `PLIVO_AUTH_TOKEN` | Telephony | — | Plivo Auth Token paired with `PLIVO_AUTH_ID`. |
| `PLIVO_CALLER_ID` | Telephony | — | Verified Plivo number in E.164 format (e.g. `+9180XXXXXXXX`). |
| `PLIVO_APP_ID` | Optional | `""` | Plivo Application ID linked to your inbound number. |
| `PLIVO_STREAM_SAMPLE_RATE` | No | `16000` | Bidirectional PCM16 sample rate (`16000` or `8000`). |
| `PLIVO_STREAM_WS_URL` | No | From `APP_URL` | Optional `wss://` override embedded in `<Stream>` XML (`?secret=` appended). |
| `ALLOWED_EMAILS` | Recommended | `""` | Comma-separated Google emails allowed on `/api/*`. |
| `GOOGLE_OAUTH_CLIENT_ID` | No | `firebase-applet-config.json` | Expected Google OAuth client ID for `aud`/`azp` verification. |

### Guardrails & ROI Defaults

| Variable | Default | Description |
| --- | --- | --- |
| `CALLING_WINDOW_START_IST` / `CALLING_WINDOW_END_IST` | `09:00` / `21:00` | Permitted outbound IST calling window (`HH:mm`). |
| `DAILY_CALL_LIMIT` | `200` | Maximum outbound calls per IST day per workspace (`429` when exceeded). |
| `MAX_CONCURRENT_CALLS` | `5` | Maximum simultaneous active outbound/demo calls. |
| `MAX_CALL_DURATION_SECONDS` | `600` | Hard duration cap (seconds) before force-closing the stream. |
| `CALL_INACTIVITY_TIMEOUT_SECONDS` | `25` | Idle silence timeout (`8–120` seconds). |
| `TELEPHONY_RATE_PER_MIN_INR` | `1.2` | Default telephony cost assumption (INR/min) for ROI analytics. |
| `GEMINI_COST_PER_MIN_INR` | `0.5` | Default AI voice cost assumption (INR/min). |
| `HUMAN_CALL_COST_PER_HOUR_INR` | `150` | Default human caller hourly baseline (INR/hr) for savings estimates. |

<details>
<summary><strong>Optional: Firestore, Model Overrides, WhatsApp & SMTP</strong></summary>

| Variable | Default | Description |
| --- | --- | --- |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | ADC / in-memory | Stringified GCP/Firebase service account JSON for non-GCP hosts. |
| `FIREBASE_PROJECT_ID` / `FIRESTORE_DATABASE_ID` | `firebase-applet-config.json` | Firebase project and named Firestore database overrides. |
| `GEMINI_VOICE_MODEL` / `GEMINI_ANALYSIS_MODEL` | `gemini-3.5-flash-lite` | Voice turn and post-call JSON extraction model overrides. |
| `STT_MODEL` / `TTS_MODEL` | `gemini-3.5-transcribe` / `gemini-3.8-flash-tts` | Speech-to-text and text-to-speech overrides (`GEMMA_API_URL`, `STT_API_URL`, `TTS_API_URL` also supported). |
| `WHATSAPP_ACCESS_TOKEN` / `WHATSAPP_PHONE_NUMBER_ID` / `WHATSAPP_API_VERSION` | `—` / `—` / `v21.0` | Meta WhatsApp Cloud API credentials. |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_WHATSAPP_FROM` | — | Optional Twilio WhatsApp fallback. |
| `WHATSAPP_WEBHOOK_URL` / `WHATSAPP_WEBHOOK_TOKEN` | — | Optional custom WhatsApp webhook gateway. |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS` | `—` / `587` / `false` | Server-only outbound SMTP relay (`SMTP_FROM_EMAIL`, `SMTP_FROM_NAME`, `SMTP_REPLY_TO` optional). |

</details>

---

## Project Structure

```text
├── server.ts                                 # Express API, Plivo webhooks & WS upgrade server
├── src/
│   ├── pages/Landing.tsx                     # Cinematic landing page + scoped Lenis scroll
│   ├── components/
│   │   ├── CustomersDashboardView.tsx        # Outbound Sheet dialer & Smart AI queue
│   │   ├── BookingsView.tsx                  # 24/7 inbound appointment & order bookings
│   │   ├── InterestAnalyticsView.tsx         # Live ROI & interest analytics
│   │   ├── CallHistoryView.tsx               # Searchable Plivo CallSids & transcripts
│   │   ├── VoiceSettingsView.tsx             # Voice presets, scripts & telephony diagnostics
│   │   ├── WhatsAppView.tsx / EmailView.tsx  # Automated & bulk outreach consoles
│   │   └── landing/
│   │       ├── SmokeCloudCanvas.tsx          # Scroll-reactive WebGL crimson-amber smoke
│   │       ├── ProblemShowcase.tsx           # Cooling Wire chronograph & TimeDecayCanvas
│   │       ├── SystemFlowShowcase.tsx        # Scroll-synced flow + LiveCallStage
│   │       ├── ComplianceGateStage.tsx       # Server Sieve & ComplianceSieveCanvas
│   │       ├── IndustryAnthology.tsx         # Split-stage voiced vertical showcase
│   │       ├── InteractiveProductDemo.tsx    # 5-view live miniature dashboard (+ demoData.ts)
│   │       └── BelowFoldSections.tsx         # Section composition, languages, equalizer & footer
│   ├── services/
│   │   ├── telephony/
│   │   │   ├── types.ts                      # Provider-agnostic TelephonyProvider contract
│   │   │   └── plivoProvider.ts              # Plivo REST, XML <Stream> & WS adapter
│   │   ├── gemmaVoiceSession.ts              # VAD -> STT -> LLM + tools -> TTS voice engine
│   │   ├── firestoreStore.ts                 # Firestore persistence + local in-memory fallback
│   │   ├── googleSheetsClient.ts             # OAuth Sheets sync & formula-safe write-backs
│   │   └── whatsappClient.ts / emailClient.ts
│   └── utils/
│       ├── telephonyAudio.ts                 # PCM16 resampling, 20 ms chunking, E.164 & XML utils
│       ├── callingWindow.ts                  # IST calling window & default workspace settings
│       ├── leadScoring.ts                    # Hot/Warm/Cold scoring & Smart AI sorting
│       ├── roiMetrics.ts                     # Funnel, objection & INR ROI calculations
│       └── securityGuards.ts                 # Constant-time checks, allowlist & rate limiter
└── .env.example                              # Environment variable template
```

---

## Scripts

| Command | Action |
| --- | --- |
| `npm run dev` | Run Express + Vite dev server via `tsx server.ts` |
| `npm run lint` | Type-check the codebase (`tsc --noEmit`) |
| `npx tsx --test "src/**/*.test.ts"` | Run the Node/tsx unit test suite |
| `npm run build` | Build production frontend into `dist/` |
| `npm start` | Serve production build (`NODE_ENV=production tsx server.ts`) |
| `npm run clean` | Remove `dist/` and `server.js` |
