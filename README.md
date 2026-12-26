# VaaniDial

VaaniDial is a full-stack AI voice calling and WhatsApp/Email outreach platform built on Node.js (Express + WebSockets), React, Google Gemini/Gemma, **Plivo** bidirectional PCM16 PSTN telephony, Google Sheets, and Cloud Firestore.

## What VaaniDial Does

- **Google Sheets Lead Sync & Write-Back**: Connects directly to a user's Google Sheet via OAuth, syncs lead rows, reconciles stale call locks, writes updated statuses/summaries/durations back safely (`RAW` mode with spreadsheet formula-injection sanitization), and logs qualified leads into an `Interested Customers` tab.
- **Real-Time AI Outbound & Inbound Voice Calls (Plivo)**: Uses a provider-agnostic `TelephonyProvider` abstraction ([src/services/telephony/](src/services/telephony/)) backed by Plivo's Voice API and bidirectional PCM16 `<Stream>` WebSockets (`16 kHz` / `8 kHz` `audio/x-l16`), running STT, conversational Gemini/Gemma responses (Hindi, English, Hinglish), and sentence-streamed TTS with barge-in (`clearAudio`) and playback-synced hang-ups (`checkpoint` / `playedStream`)—plus an in-browser live Voice Demo mode.
- **Inbound Appointment Bookings**: Extracts booking intent from inbound caller transcripts, manages time slots, and syncs confirmed bookings into a `Customer Bookings` Google Sheet tab.
- **Automated & Bulk WhatsApp Outreach**: Supports QR-linked WhatsApp Web sessions inside the dashboard as well as Meta Cloud API, Twilio WhatsApp, or custom webhook delivery, with background broadcast jobs and delivery logging to a `WhatsApp Logs` sheet tab.
- **Automated & Bulk SMTP Email Messenger**: Sends rich HTML + plain-text post-call follow-up emails and background email broadcasts over SMTP as a parallel or alternative channel to WhatsApp, respecting DND and IST calling windows and logging to an `Email Logs` Google Sheet tab.
- **Persistent State in Cloud Firestore**: Stores workspace-scoped data under `workspaces/{workspaceId}/...` with automatic in-memory fallback for local development when no GCP/Firebase credentials are present.
- **Lead Scoring, Calling Window & ROI Analytics**: Qualifies every completed call into `Hot` / `Warm` / `Cold` (0–100 score + objections + next best action), supports Smart Queue calling order, enforces IST calling hours, respects immediate customer DND opt-outs during live calls, and renders a live ROI dashboard with CSV export.
- **Security & Cost Controls**: Enforces authenticated Google OAuth `tokeninfo` audience checks (`aud`/`azp`), `ALLOWED_EMAILS` user allowlists, per-user rate limiting, daily/concurrent outbound call caps, strict Indian mobile number (`+91` / 10-digit) validation, XML-escaped `<Stream>` responses, and mandatory `?secret=` authentication on telephony WebSocket upgrades.

---

## Environment Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Yes (for AI) | — | Google Gemini API key for voice responses, STT, TTS, and post-call analysis. |
| `APP_URL` | Yes (for PSTN) | — | Public `https://` origin of the app (used for Plivo Answer XML & hangup webhooks). |
| `PORT` | No | `3000` | HTTP and WebSocket server listening port. |
| `NODE_ENV` | Prod: Yes | `development` | Set to `production` in deployment so `server.ts` serves `dist/`. |
| `PLIVO_WS_SECRET` | Yes (for PSTN) | — | Shared secret required as `?secret=<PLIVO_WS_SECRET>` on Plivo WebSocket upgrades. |
| `ALLOWED_EMAILS` | Recommended | `""` | Comma-separated Google emails allowed to access `/api/*`. Empty allows any valid app-audience user (logs startup warning). |
| `GOOGLE_OAUTH_CLIENT_ID` | No | `firebase-applet-config.json` | Expected Google OAuth client ID for verifying token `aud`/`azp`. |
| `PLIVO_AUTH_ID` | Telephony | — | Plivo Account Auth ID (starts with `MA` or `SA`). |
| `PLIVO_AUTH_TOKEN` | Telephony | — | Plivo Account Auth Token paired with `PLIVO_AUTH_ID`. |
| `PLIVO_CALLER_ID` | Telephony | — | Active Plivo phone number or verified Caller ID in E.164 format (e.g. `+9180XXXXXXXX`). |
| `PLIVO_APP_ID` | Optional | `""` | Plivo Application ID linked to your inbound Plivo number. |
| `PLIVO_STREAM_SAMPLE_RATE` | No | `16000` | Bidirectional PCM16 stream sample rate (`16000` or `8000`). |
| `PLIVO_STREAM_WS_URL` | No | Derived from `APP_URL` | Optional explicit `wss://` override embedded in Plivo `<Stream>` XML (`?secret=` appended automatically). |
| `MAX_CALL_DURATION_SECONDS` | No | `600` | Hard call duration cap (seconds) before the server force-closes the WebSocket stream. |
| `DAILY_CALL_LIMIT` | No | `200` | Maximum outbound calls allowed per IST day per workspace (`429` when exceeded). |
| `MAX_CONCURRENT_CALLS` | No | `5` | Maximum concurrent active outbound/demo calls allowed (`429` when exceeded). |
| `CALLING_WINDOW_START_IST` | No | `09:00` | Default IST start time (`HH:mm`) for permitted outbound calls and auto follow-ups. |
| `CALLING_WINDOW_END_IST` | No | `21:00` | Default IST end time (`HH:mm`) for permitted outbound calls and auto follow-ups. |
| `TELEPHONY_RATE_PER_MIN_INR` | No | `1.2` | Default telephony per-minute rate (INR) used for ROI cost estimates. |
| `GEMINI_COST_PER_MIN_INR` | No | `0.5` | Default Gemini voice AI per-minute rate (INR) used for ROI cost estimates. |
| `HUMAN_CALL_COST_PER_HOUR_INR` | No | `150` | Default human caller hourly baseline (INR) for staff savings estimates. |
| `CALL_INACTIVITY_TIMEOUT_SECONDS` | No | `25` | Idle caller silence timeout in seconds before closing a call (`8`–`120`). |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Outside GCP | ADC / in-memory | Stringified GCP/Firebase service account JSON for durable Firestore access on non-GCP hosts. |
| `FIREBASE_PROJECT_ID` | No | `firebase-applet-config.json` | Firebase project ID override. |
| `FIRESTORE_DATABASE_ID` | No | `firebase-applet-config.json` | Named Firestore database ID override. |
| `GEMINI_ANALYSIS_MODEL` | No | `gemini-3.5-flash-lite` | Gemini model for structured post-call JSON extraction. |
| `GEMINI_VOICE_MODEL` | No | `gemini-3.5-flash-lite` | Gemini model for low-latency conversational replies. |
| `STT_MODEL` / `TTS_MODEL` | No | `gemini-3.5-transcribe` / `gemini-3.8-flash-tts` | Speech-to-text and text-to-speech model overrides (`GEMMA_API_URL`, `STT_API_URL`, `TTS_API_URL` also supported). |
| `WHATSAPP_ACCESS_TOKEN` | Optional | — | Meta WhatsApp Cloud API bearer token. |
| `WHATSAPP_PHONE_NUMBER_ID` | Optional | — | Meta WhatsApp Cloud API sender Phone Number ID. |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_WHATSAPP_FROM` | Optional | — | Twilio WhatsApp messaging credentials. |
| `WHATSAPP_WEBHOOK_URL` / `WHATSAPP_WEBHOOK_TOKEN` | Optional | — | Custom WhatsApp gateway webhook endpoint and bearer token. |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` | Email | — | Outbound SMTP relay credentials (`SMTP_FROM_EMAIL`, `SMTP_FROM_NAME`, `SMTP_REPLY_TO`, `SMTP_SECURE` optional). |

---

## Local Setup

1. **Install dependencies** (requires Node.js `>=22`):
   ```bash
   npm install
   ```
2. **Configure environment variables**:
   Copy `.env.example` to `.env` and fill in your Plivo, Gemini, and optional Firestore/WhatsApp/SMTP credentials. (Without GCP/Firebase credentials, the server cleanly falls back to in-memory cache.)
3. **Run in development**:
   ```bash
   npm run dev
   ```
4. **Run type checks and unit tests**:
   ```bash
   npm run lint
   npx tsx --test "src/**/*.test.ts"
   ```
5. **Build and run in production**:
   ```bash
   npm run build
   npm start
   ```
6. **Health checks**:
   - `GET /healthz` returns `200 {"status":"ok"}` without authentication.
   - `GET /api/health` returns operational diagnostics (detailed Plivo URLs require auth).

---

## Plivo Setup (Outbound & Inbound)

1. **WebSocket Secret (`PLIVO_WS_SECRET`)**:
   Generate a strong random token (e.g. `openssl rand -hex 32`) and set it as `PLIVO_WS_SECRET`. Upgrades to `/ws/telephony-stream` without `?secret=<PLIVO_WS_SECRET>` are rejected with HTTP `401`.
2. **Outbound Calls**:
   VaaniDial invokes `POST https://api.plivo.com/v1/Account/{PLIVO_AUTH_ID}/Call/` automatically with:
   - `answer_url`: `https://<your-domain>/api/telephony/answer?...` (returns bidirectional PCM16 `<Stream>` XML with `extraHeaders` and `?secret=`)
   - `hangup_url`: `https://<your-domain>/api/telephony/webhook?token=...`
3. **Inbound Calls**:
   In **Plivo Console → Voice → Applications**, create/edit an application attached to your Plivo number:
   - **Answer URL**: `https://<your-domain>/api/telephony/answer` (`POST`)
   - **Hangup URL**: `https://<your-domain>/api/telephony/webhook` (`POST`)

---

## Architecture Highlights

- `src/services/telephony/types.ts` — Provider-agnostic `TelephonyProvider` contract.
- `src/services/telephony/plivoProvider.ts` — Full Plivo REST, XML `<Stream>`, webhook, and bidirectional PCM16 WebSocket adapter.
- `src/utils/telephonyAudio.ts` — Shared pure PCM16 resampling, 20 ms frame chunking, XML escaping, E.164 formatting, and metadata parsing.
- `src/services/gemmaVoiceSession.ts` — Telephony-independent real-time voice engine (VAD → STT → LLM + tools → TTS).
