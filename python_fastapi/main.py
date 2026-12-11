from contextlib import asynccontextmanager
from fastapi import FastAPI, Form, HTTPException, WebSocket

from config import get_settings
from exotel_service import ExotelService
from gemini_live_bridge import GeminiLiveBridge
from logger import log_step, setup_logger
from models import CampaignStateResponse, RawLead
from scheduler import CampaignScheduler
from sheets_service import GoogleSheetsService

settings = get_settings()
logger = setup_logger("vaanidial")

sheets_service = GoogleSheetsService(settings, logger)
exotel_service = ExotelService(settings, logger)
gemini_bridge = GeminiLiveBridge(settings, logger)
scheduler = CampaignScheduler(
    settings=settings,
    sheets=sheets_service,
    exotel=exotel_service,
    gemini=gemini_bridge,
    logger=logger,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    log_step(logger, "SYSTEM", "VaaniDial FastAPI server started.")
    yield
    await scheduler.stop()
    log_step(logger, "SYSTEM", "VaaniDial FastAPI server stopped cleanly.")


app = FastAPI(
    title="VaaniDial — Exotel + Gemini Live Hindi Voice Dialer",
    version="1.0.0",
    lifespan=lifespan,
)


@app.get("/health")
async def health_check():
    state = scheduler.get_state()
    return {"status": "ok", "campaign": state.model_dump()}


@app.get("/leads/pending", response_model=list[RawLead])
async def list_pending_leads():
    """Returns all rows from Raw_Leads whose Status column is empty."""
    try:
        return await sheets_service.get_pending_raw_leads()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/campaign/start", response_model=CampaignStateResponse)
async def start_campaign():
    """Starts the row-by-row outbound dialer (24/7 calling, 30s inter-call gap)."""
    scheduler.start()
    return scheduler.get_state()


@app.post("/campaign/stop", response_model=CampaignStateResponse)
async def stop_campaign():
    """Gracefully stops the active campaign worker."""
    await scheduler.stop()
    return scheduler.get_state()


@app.get("/campaign/status", response_model=CampaignStateResponse)
async def campaign_status():
    return scheduler.get_state()


@app.post("/exotel/webhook")
async def exotel_status_webhook(
    CallSid: str = Form(...),
    Status: str = Form("completed"),
):
    """Receives terminal call status callbacks from Exotel."""
    log_step(
        logger,
        "EXOTEL_WEBHOOK",
        f"Received terminal status='{Status}'.",
        call_sid=CallSid,
    )
    scheduler.mark_webhook_completed(CallSid, Status)
    return {"received": True, "call_sid": CallSid, "status": Status}


@app.websocket("/exotel/media-stream")
async def exotel_media_stream(websocket: WebSocket, call_sid: str = ""):
    """
    Bidirectional WebSocket endpoint configured inside Exotel Voicebot Applet.
    Streams customer voice audio directly to Gemini Live API (Hindi voice).
    """
    await websocket.accept()
    ctx = scheduler.active_calls.get(call_sid)
    lead = ctx.lead if ctx else RawLead(row_number=2, name="Customer", phone="unknown")

    try:
        transcript = await gemini_bridge.handle_exotel_stream(
            websocket=websocket,
            lead=lead,
            call_sid=call_sid or "direct-stream",
        )
        if ctx:
            ctx.transcript.extend(transcript)
            ctx.done_event.set()
    except Exception as exc:
        log_step(
            logger,
            "GEMINI_LIVE",
            f"Media stream bridge error: {exc}",
            level="ERROR",
            lead_phone=lead.phone,
            call_sid=call_sid,
            exc=exc,
        )
        if ctx:
            ctx.done_event.set()
    finally:
        try:
            await websocket.close()
        except Exception:
            pass
