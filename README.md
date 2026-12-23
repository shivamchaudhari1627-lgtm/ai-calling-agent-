# VaaniDial

VaaniDial is a full-stack AI voice calling and WhatsApp outreach platform built on Node.js (Express + WebSockets), React, Google Gemini, Exotel PSTN telephony, Google Sheets, and Cloud Firestore.

## What VaaniDial Does

- **Google Sheets Lead Sync & Write-Back**: Connects directly to a user's Google Sheet via OAuth, syncs lead rows, reconciles stale call locks, writes updated statuses/summaries/durations back safely (`RAW` mode with spreadsheet formula-injection sanitization), and logs qualified leads into an `Interested Customers` tab.
- **Real-Time AI Outbound & Inbound Voice Calls**: Integrates with Exotel Media Streams / Voicebot WebSockets (`8 kHz` 16-bit PCM) and runs bidirectional speech-to-text, conversational Gemini responses (Hindi, English, Hinglish), and text-to-speech—plus an in-browser live Voice Demo mode.
- **Inbound Appointment Bookings**: Extracts booking intent from inbound caller transcripts, manages time slots, and syncs confirmed bookings into a `Customer Bookings` Google Sheet tab.
- **Automated & Bulk WhatsApp Outreach**: Supports QR-linked WhatsApp Web sessions inside the dashboard as well as Meta Cloud API, Twilio WhatsApp, or custom webhook delivery, with background broadcast jobs and delivery logging to a `WhatsApp Logs` sheet tab.
- **Automated & Bulk SMTP Email Messenger**: Sends rich HTML + plain-text post-call follow-up emails (with AI call summaries, booking confirmations, location, payment, and brochure links) and background email broadcasts over SMTP as a parallel or alternative messenger channel to WhatsApp, respecting DND and IST calling windows and logging to an `Email Logs` Google Sheet tab.
- **Persistent State in Cloud Firestore**: Stores legacy collections (`calls`, `inboundBookings`, `whatsappStore`) alongside workspace-scoped data under `workspaces/{workspaceId}/...` (`settings/config`, `settings/whatsapp`, `settings/email`, `calls`, `bookings`, `whatsappLogs`, `whatsappQueue`, `emailLogs`, `emailQueue`, `dailyQuota`) so active calls, lead scores, queued follow-ups, and late Exotel webhooks survive server restarts cleanly per workspace.
- **Lead Scoring, Calling Window & ROI Analytics**: Qualifies every completed call into `Hot` / `Warm` / `Cold` (0–100 score + objections + next best action), supports Smart Queue calling order, enforces IST calling hours with queued WhatsApp post-call follow-ups, respects immediate customer DND opt-outs during live calls, and renders a live ROI dashboard with CSV export.
- **Security & Cost Controls**: Enforces authenticated Google OAuth `tokeninfo` audience checks (`aud`/`azp`), `ALLOWED_EMAILS` user allowlists, per-user rate limiting, daily/concurrent outbound call caps, strict Indian mobile number (`+91` / 10-digit) validation, and mandatory `?secret=` authentication on Exotel WebSocket upgrades.

---

## Environment Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Yes | — | Google Gemini API key for voice responses, STT, TTS, and post-call analysis. |
| `APP_URL` | Yes | — | Public `https://` origin of the app (used for Exotel status webhooks and Dynamic WS URLs). |
| `PORT` | No | `3000` | HTTP and WebSocket server listening port. |
| `NODE_ENV` | Prod: Yes | `development` | Set to `production` in deployment so `server.ts` serves `dist/`. |
| `EXOTEL_WS_SECRET` | Yes | — | Shared secret required as `?secret=<EXOTEL_WS_SECRET>` on Exotel WebSocket upgrades. |
| `ALLOWED_EMAILS` | Recommended | `""` | Comma-separated Google emails allowed to access `/api/*`. Empty allows any valid app-audience user (logs startup warning). |
| `GOOGLE_OAUTH_CLIENT_ID` | No | `firebase-applet-config.json` | Expected Google OAuth client ID for verifying token `aud`/`azp`. |
| `MAX_CALL_DURATION_SECONDS` | No | `600` | Hard call duration cap (seconds) before the server force-closes the WebSocket stream. |
| `DAILY_CALL_LIMIT` | No | `200` | Maximum outbound calls allowed per IST day per workspace (`429` when exceeded). |
| `MAX_CONCURRENT_CALLS` | No | `5` | Maximum concurrent active outbound/demo calls allowed (`429` when exceeded). |
| `CALLING_WINDOW_START_IST` | No | `09:00` | Default IST start time (`HH:mm`) for permitted outbound calls and auto follow-ups. |
| `CALLING_WINDOW_END_IST` | No | `21:00` | Default IST end time (`HH:mm`) for permitted outbound calls and auto follow-ups. |
| `EXOTEL_RATE_PER_MIN_INR` | No | `1.2` | Default Exotel per-minute rate (INR) used for ROI cost estimates. |
| `GEMINI_COST_PER_MIN_INR` | No | `0.5` | Default Gemini voice AI per-minute rate (INR) used for ROI cost estimates. |
| `HUMAN_CALL_COST_PER_HOUR_INR` | No | `150` | Default human caller hourly baseline (INR) for staff savings estimates. |
| `EXOTEL_API_KEY` | Telephony | — | Exotel API key for placing outbound PSTN calls. |
| `EXOTEL_API_TOKEN` | Telephony | — | Exotel API token paired with `EXOTEL_API_KEY`. |
| `EXOTEL_SID` | Telephony | — | Exotel Account SID. |
| `EXOTEL_SUBDOMAIN` | No | `api.exotel.com` | Exotel API regional domain (`api.exotel.com` or `api.in.exotel.com`). |
| `EXOTEL_CALLER_ID` | Telephony | — | ExoPhone virtual caller ID number registered on Exotel. |
| `EXOTEL_APP_ID` | Telephony | — | Exotel App Bazaar flow ID containing your Voicebot/Stream applet. |
| `EXOTEL_VOICEBOT_WS_URL` | No | Derived from `APP_URL` | Optional custom `wss://` URL returned by `/api/exotel/voicebot-url` (`?secret=` is appended automatically). |
| `CALL_INACTIVITY_TIMEOUT_SECONDS` | No | `25` | Idle caller silence timeout in seconds before closing a call (`8`–`120`). |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Outside GCP | ADC | Stringified GCP/Firebase service account JSON for Firestore access on non-GCP hosts like Render. |
| `FIREBASE_PROJECT_ID` | No | `firebase-applet-config.json` | Firebase project ID override. |
| `FIRESTORE_DATABASE_ID` | No | `firebase-applet-config.json` | Named Firestore database ID override. |
| `GEMINI_ANALYSIS_MODEL` | No | `gemini-3.5-flash-lite` | Gemini model for structured post-call JSON extraction. |
| `GEMINI_VOICE_MODEL` | No | `gemini-3.5-flash-lite` | Gemini model for low-latency conversational replies. |
| `STT_MODEL` / `TTS_MODEL` | No | `gemini-3.5-transcribe` / `gemini-3.8-flash-tts` | Speech-to-text and text-to-speech model overrides (`GEMMA_API_URL`, `STT_API_URL`, `TTS_API_URL` also supported). |
| `WHATSAPP_ACCESS_TOKEN` | Optional | — | Meta WhatsApp Cloud API bearer token. |
| `WHATSAPP_PHONE_NUMBER_ID` | Optional | — | Meta WhatsApp Cloud API sender Phone Number ID. |
| `WHATSAPP_API_VERSION` | No | `v21.0` | Meta Graph API version. |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_WHATSAPP_FROM` | Optional | — | Twilio WhatsApp messaging credentials. |
| `WHATSAPP_WEBHOOK_URL` / `WHATSAPP_WEBHOOK_TOKEN` | Optional | — | Custom WhatsApp gateway webhook endpoint and bearer token. |
| `SMTP_HOST` | Email | — | SMTP relay hostname (e.g., `smtp.gmail.com`, `smtp-relay.brevo.com`, `email-smtp.ap-south-1.amazonaws.com`). |
| `SMTP_PORT` | No | `587` | SMTP server port (`587` for STARTTLS, `465` for implicit TLS). |
| `SMTP_SECURE` | No | `false` (`true` on `465`) | Set `true` for implicit TLS/SSL on port 465; `false` for STARTTLS. |
| `SMTP_USER` / `SMTP_PASS` | Email | — | Server-side SMTP authentication username and password / app password. |
| `SMTP_FROM_EMAIL` / `SMTP_FROM_NAME` | No | `SMTP_USER` / `VaaniDial` | Verified sender email address and display name for outgoing emails. |
| `SMTP_REPLY_TO` | No | `SMTP_FROM_EMAIL` | Reply-To address so customer email replies route back to your team inbox. |

---

## Local Setup

1. **Install dependencies** (requires Node.js `>=22`):
   ```bash
   npm install
   ```
2. **Configure environment variables**:
   Copy `.env.example` to `.env` and fill in `GEMINI_API_KEY`, `APP_URL`, `EXOTEL_WS_SECRET`, `ALLOWED_EMAILS`, Exotel credentials, and Firestore credentials (`FIREBASE_SERVICE_ACCOUNT_JSON` when running outside Google Cloud).
3. **Run in development**:
   ```bash
   npm run dev
   ```
4. **Build and run in production**:
   ```bash
   npm run build
   npm start
   ```
5. **Health check**:
   `GET /healthz` returns `200 {"status":"ok"}` without authentication for uptime monitors. Authenticated operational diagnostics are exposed at `GET /api/health`.

---

## Exotel Applet Configuration

VaaniDial supports both **Static WebSocket URL** and **Dynamic URL** modes inside your Exotel App Bazaar flow:

1. **WebSocket Secret (`EXOTEL_WS_SECRET`)**:
   Generate a strong random token (for example `openssl rand -hex 32`) and set it as `EXOTEL_WS_SECRET`.
   The server rejects WebSocket upgrades to `/ws/exotel-voicebot`, `/exotel/media-stream`, and `/exotel/voicebot` with **HTTP `401`** unless the query string carries `?secret=<EXOTEL_WS_SECRET>`.
2. **Option A — Exotel Dynamic URL Mode (Recommended)**:
   In your Exotel Voicebot / Stream applet, set the Dynamic URL endpoint to:
   ```text
   https://<your-domain>/api/exotel/voicebot-url
   ```
   VaaniDial returns the `wss://` stream URL with `?secret=<EXOTEL_WS_SECRET>` appended automatically.
3. **Option B — Static WebSocket URL Mode**:
   If configuring a static WebSocket URL directly in the Exotel applet, include the secret query parameter explicitly:
   ```text
   wss://<your-domain>/exotel/media-stream?secret=<EXOTEL_WS_SECRET>
   ```
4. **Status Callback**:
   Outbound calls register `https://<your-domain>/api/exotel/webhook` as `StatusCallback` for terminal call reconciliation and Sheet/Firestore updates.

---

## Render Deployment Notes

- **Use a Paid Always-On Instance**: Do **not** deploy on Render's Free tier. Free instances spin down after inactivity, which drops active Exotel/demo WebSockets, disconnects linked WhatsApp Web sessions, breaks background broadcast queues, and resets in-memory rate-limiter windows. Choose a paid always-on Web Service plan (e.g., Starter or Standard) with a single running instance so stateful WebSocket/WhatsApp sessions and rate limiters stay consistent.
- **Required Build & Start Settings**:
  - **Node Version**: `>=22` (declared in `package.json` `engines`)
  - **Build Command**: `npm install && npm run build`
  - **Start Command**: `npm start` (executes `NODE_ENV=production tsx server.ts`)
  - **Health Check Path**: `/healthz`
- **Production Environment Variables**:
  - Set `NODE_ENV=production`
  - Set `APP_URL=https://<your-render-service>.onrender.com`
  - Set `EXOTEL_WS_SECRET` and `ALLOWED_EMAILS`
  - Set `FIREBASE_SERVICE_ACCOUNT_JSON` (full service account JSON for project `gen-lang-client-0275658673` with Firestore access) because Render does not provide GCP Application Default Credentials.
